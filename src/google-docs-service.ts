import { google, docs_v1, drive_v3 } from 'googleapis';
import { OAuth2Client } from 'google-auth-library';
import * as fs from 'fs/promises';
import * as path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const TOKEN_PATH = path.join(process.cwd(), 'token.json');
const CREDENTIALS_PATH = path.join(process.cwd(), 'credentials.json');

export interface DocumentInfo {
  id: string;
  title: string;
  url: string;
  createdTime?: string;
  modifiedTime?: string;
}

export interface DocumentContent {
  id: string;
  title: string;
  content: string;
}

export class GoogleDocsService {
  private oauth2Client: OAuth2Client;
  private docs: docs_v1.Docs | null = null;
  private drive: drive_v3.Drive | null = null;

  constructor(
    private clientId: string,
    private clientSecret: string,
    private redirectUri: string
  ) {
    this.oauth2Client = new OAuth2Client(clientId, clientSecret, redirectUri);
  }

  /**
   * Initialize and authenticate with Google APIs
   */
  async initialize(): Promise<void> {
    // Load token if it exists
    try {
      const token = JSON.parse(await fs.readFile(TOKEN_PATH, 'utf8'));
      this.oauth2Client.setCredentials(token);
    } catch (error) {
      // Token will be generated during OAuth flow
      // If no token exists, we need to authenticate first
      throw new Error('No authentication token found. Please run: npm run setup');
    }

    // Refresh token if needed
    if (this.oauth2Client.credentials.refresh_token) {
      try {
        await this.oauth2Client.refreshAccessToken();
        // Save refreshed token
        await fs.writeFile(TOKEN_PATH, JSON.stringify(this.oauth2Client.credentials, null, 2));
      } catch (error) {
        console.error('Failed to refresh token. Re-authentication may be required.');
        throw new Error('Token refresh failed. Please run: npm run setup');
      }
    }

    // Verify we have valid credentials
    if (!this.oauth2Client.credentials.access_token) {
      throw new Error('No valid access token. Please run: npm run setup');
    }

    this.docs = google.docs({ version: 'v1', auth: this.oauth2Client });
    this.drive = google.drive({ version: 'v3', auth: this.oauth2Client });
  }

  /**
   * Get OAuth authorization URL
   */
  getAuthUrl(): string {
    const scopes = [
      'https://www.googleapis.com/auth/documents',
      'https://www.googleapis.com/auth/drive.file',
    ];

    return this.oauth2Client.generateAuthUrl({
      access_type: 'offline',
      scope: scopes,
      prompt: 'consent',
    });
  }

  /**
   * Exchange authorization code for tokens
   */
  async getToken(code: string): Promise<void> {
    const { tokens } = await this.oauth2Client.getToken(code);
    this.oauth2Client.setCredentials(tokens);
    await fs.writeFile(TOKEN_PATH, JSON.stringify(tokens, null, 2));
  }

  /**
   * Ensure the service is initialized
   */
  private async ensureInitialized(): Promise<void> {
    if (!this.docs || !this.drive) {
      await this.initialize();
    }
  }

  /**
   * Create a new Google Doc
   */
  async createDocument(title: string, folderId?: string): Promise<DocumentInfo> {
    await this.ensureInitialized();
    if (!this.docs) throw new Error('Docs service not initialized');
    if (!this.drive) throw new Error('Drive service not initialized');

    // Create document
    const response = await this.docs.documents.create({
      requestBody: {
        title: title,
      },
    });

    const documentId = response.data.documentId!;
    if (!documentId) {
      throw new Error('Failed to create document: no document ID returned');
    }

    // Move to folder if specified
    if (folderId) {
      await this.drive.files.update({
        fileId: documentId,
        addParents: folderId,
        fields: 'id, parents',
      });
    }

    return {
      id: documentId,
      title: title,
      url: `https://docs.google.com/document/d/${documentId}/edit`,
      createdTime: response.data.documentId,
    };
  }

  /**
   * Write content to a document
   */
  async writeToDocument(
    documentId: string,
    content: string,
    mode: 'append' | 'replace' = 'append'
  ): Promise<void> {
    await this.ensureInitialized();
    if (!this.docs) throw new Error('Docs service not initialized');

    let startIndex = 1;

    if (mode === 'replace') {
      // Get current document to find end index
      const doc = await this.docs.documents.get({ documentId });
      const endIndex = doc.data.body?.content?.[doc.data.body.content.length - 1]?.endIndex || 1;

      // Delete all content except the last newline
      if (endIndex > 1) {
        await this.docs.documents.batchUpdate({
          documentId,
          requestBody: {
            requests: [
              {
                deleteContentRange: {
                  range: {
                    startIndex: 1,
                    endIndex: endIndex - 1,
                  },
                },
              },
            ],
          },
        });
      }
      startIndex = 1;
    } else {
      // Get current document to find insertion point
      const doc = await this.docs.documents.get({ documentId });
      let endIndex = doc.data.body?.content?.[doc.data.body.content.length - 1]?.endIndex || 1;
      
      // Insert newline before appending if not at start
      if (endIndex > 1) {
        await this.docs.documents.batchUpdate({
          documentId,
          requestBody: {
            requests: [
              {
                insertText: {
                  location: {
                    index: endIndex - 1,
                  },
                  text: '\n',
                },
              },
            ],
          },
        });
        // After inserting newline, the end index increases by 1
        endIndex += 1;
      }
      startIndex = endIndex;
    }

    // Parse markdown-like content and convert to Google Docs format
    const requests = this.parseMarkdownToRequests(content, startIndex);

    await this.docs.documents.batchUpdate({
      documentId,
      requestBody: {
        requests,
      },
    });
  }

  /**
   * Publish a markdown file to Google Docs
   * Creates a new document and writes the markdown content
   */
  async publishMarkdownFile(
    filePath: string,
    title?: string,
    folderId?: string
  ): Promise<DocumentInfo> {
    await this.ensureInitialized();

    // Resolve file path (handle both absolute and relative paths)
    const resolvedPath = path.isAbsolute(filePath) 
      ? filePath 
      : path.resolve(process.cwd(), filePath);

    // Read markdown file with error handling
    let markdownContent: string;
    try {
      markdownContent = await fs.readFile(resolvedPath, 'utf8');
    } catch (error) {
      if (error instanceof Error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
          throw new Error(`File not found: ${resolvedPath}`);
        }
        throw new Error(`Failed to read file ${resolvedPath}: ${error.message}`);
      }
      throw error;
    }
    
    // Extract title from filename or first heading if not provided
    let docTitle = title;
    if (!docTitle) {
      const fileName = path.basename(resolvedPath, path.extname(resolvedPath));
      docTitle = fileName;
      
      // Try to extract title from first H1 heading
      const h1Match = markdownContent.match(/^#\s+(.+)$/m);
      if (h1Match) {
        docTitle = h1Match[1].trim();
      }
    }

    // Create document
    const doc = await this.createDocument(docTitle, folderId);

    // Write markdown content
    await this.writeToDocument(doc.id, markdownContent, 'replace');

    return doc;
  }

  /**
   * Publish markdown content to a new Google Doc
   */
  async publishMarkdownContent(
    markdownContent: string,
    title: string,
    folderId?: string
  ): Promise<DocumentInfo> {
    await this.ensureInitialized();

    // Extract title from first H1 heading if not provided
    let docTitle = title;
    if (!docTitle || docTitle.trim() === '') {
      const h1Match = markdownContent.match(/^#\s+(.+)$/m);
      if (h1Match) {
        docTitle = h1Match[1].trim();
      } else {
        docTitle = 'Untitled Document';
      }
    }

    // Create document
    const doc = await this.createDocument(docTitle, folderId);

    // Write markdown content
    await this.writeToDocument(doc.id, markdownContent, 'replace');

    return doc;
  }

  /**
   * Parse markdown content into Google Docs API requests
   * Supports: headings, bold, italic, code, links, lists, blockquotes
   */
  private parseMarkdownToRequests(content: string, startIndex?: number): any[] {
    const requests: any[] = [];
    const lines = content.split('\n');
    let currentIndex = startIndex || 1;
    let inCodeBlock = false;
    let codeBlockContent: string[] = [];

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const trimmed = line.trim();

      // Handle code blocks
      if (trimmed.startsWith('```')) {
        if (inCodeBlock) {
          // End code block
          const codeText = codeBlockContent.join('\n');
          if (codeText) {
            const insertRequest = {
              insertText: {
                location: { index: currentIndex },
                text: codeText + '\n',
              },
            };
            requests.push(insertRequest);
            
            // Apply code formatting (monospace)
            requests.push({
              updateTextStyle: {
                range: {
                  startIndex: currentIndex,
                  endIndex: currentIndex + codeText.length,
                },
                textStyle: {
                  weightedFontFamily: {
                    fontFamily: 'Courier New',
                  },
                },
                fields: 'weightedFontFamily',
              },
            });
            currentIndex += codeText.length + 1;
          }
          codeBlockContent = [];
          inCodeBlock = false;
        } else {
          // Start code block
          inCodeBlock = true;
          // Language is captured but not added as comment (removed unwanted comment)
        }
        continue;
      }

      if (inCodeBlock) {
        codeBlockContent.push(line);
        continue;
      }

      // Empty line
      if (!trimmed) {
        requests.push({
          insertText: {
            location: { index: currentIndex },
            text: '\n',
          },
        });
        currentIndex += 1;
        continue;
      }

      // Check for headings (H1-H6)
      const headingMatch = trimmed.match(/^(#{1,6})\s+(.+)$/);
      if (headingMatch) {
        const level = headingMatch[1].length;
        const text = headingMatch[2];
        const headingStyle = ['HEADING_1', 'HEADING_2', 'HEADING_3', 'HEADING_4', 'HEADING_5', 'HEADING_6'][level - 1] || 'HEADING_1';
        
        requests.push({
          insertText: {
            location: { index: currentIndex },
            text: text + '\n',
          },
        });
        
        requests.push({
          updateParagraphStyle: {
            range: {
              startIndex: currentIndex,
              endIndex: currentIndex + text.length,
            },
            paragraphStyle: {
              namedStyleType: headingStyle,
            },
            fields: 'namedStyleType',
          },
        });
        currentIndex += text.length + 1;
        listType = null;
        continue;
      }

      // Check for blockquote
      if (trimmed.startsWith('> ')) {
        const text = trimmed.substring(2);
        requests.push({
          insertText: {
            location: { index: currentIndex },
            text: text + '\n',
          },
        });
        requests.push({
          updateParagraphStyle: {
            range: {
              startIndex: currentIndex,
              endIndex: currentIndex + text.length,
            },
            paragraphStyle: {
              indentFirstLine: { magnitude: 18, unit: 'PT' },
              indentStart: { magnitude: 18, unit: 'PT' },
            },
            fields: 'indentFirstLine,indentStart',
          },
        });
        currentIndex += text.length + 1;
        listType = null;
        continue;
      }

      // Check for horizontal rule
      if (trimmed.match(/^[-*_]{3,}$/)) {
        requests.push({
          insertText: {
            location: { index: currentIndex },
            text: '\n',
          },
        });
        currentIndex += 1;
        continue;
      }

      // Check for numbered list
      const orderedListMatch = trimmed.match(/^(\d+)\.\s+(.+)$/);
      if (orderedListMatch) {
        const text = orderedListMatch[2];
        const textStart = currentIndex;
        requests.push({
          insertText: {
            location: { index: currentIndex },
            text: text + '\n',
          },
        });
        requests.push({
          createParagraphBullets: {
            range: {
              startIndex: textStart,
              endIndex: textStart + text.length,
            },
            bulletPreset: 'NUMBERED_DECIMAL_ALPHA_ROMAN',
          },
        });
        currentIndex += text.length + 1;
        continue;
      }

      // Check for bullet list
      if (trimmed.match(/^[-*+]\s+(.+)$/)) {
        const text = trimmed.substring(2);
        const textStart = currentIndex;
        requests.push({
          insertText: {
            location: { index: currentIndex },
            text: text + '\n',
          },
        });
        requests.push({
          createParagraphBullets: {
            range: {
              startIndex: textStart,
              endIndex: textStart + text.length,
            },
            bulletPreset: 'BULLET_DISC_CIRCLE_SQUARE',
          },
        });
        currentIndex += text.length + 1;
        continue;
      }

      // Regular paragraph with inline formatting
      const paragraphStart = currentIndex;
      const { text, textRuns } = this.parseInlineMarkdown(trimmed);
      
      requests.push({
        insertText: {
          location: { index: currentIndex },
          text: text + '\n',
        },
      });

      // Apply text formatting - combine overlapping runs into single requests
      if (textRuns.length > 0) {
        // Group runs by position and combine formatting
        const formattingMap = new Map<string, {
          start: number;
          end: number;
          bold?: boolean;
          italic?: boolean;
          code?: boolean;
          link?: string;
        }>();

        for (const run of textRuns) {
          if (run.start === run.end) continue;
          
          const key = `${run.start}-${run.end}`;
          const existing = formattingMap.get(key);
          
          if (existing) {
            // Combine formatting
            if (run.bold) existing.bold = true;
            if (run.italic) existing.italic = true;
            if (run.code) existing.code = true;
            if (run.link) existing.link = run.link;
          } else {
            formattingMap.set(key, { ...run });
          }
        }

        // Create update requests for each unique range
        for (const run of formattingMap.values()) {
          const updateRequest: any = {
            updateTextStyle: {
              range: {
                startIndex: paragraphStart + run.start,
                endIndex: paragraphStart + run.end,
              },
              textStyle: {},
              fields: '',
            },
          };

          const fields: string[] = [];
          if (run.bold) {
            updateRequest.updateTextStyle.textStyle.bold = true;
            fields.push('bold');
          }
          if (run.italic) {
            updateRequest.updateTextStyle.textStyle.italic = true;
            fields.push('italic');
          }
          if (run.code) {
            updateRequest.updateTextStyle.textStyle.weightedFontFamily = {
              fontFamily: 'Courier New',
            };
            fields.push('weightedFontFamily');
          }
          if (run.link) {
            updateRequest.updateTextStyle.textStyle.link = {
              url: run.link,
            };
            fields.push('link');
          }

          if (fields.length > 0) {
            updateRequest.updateTextStyle.fields = fields.join(',');
            requests.push(updateRequest);
          }
        }
      }

      currentIndex += text.length + 1;
    }

    // Handle any remaining code block
    if (inCodeBlock && codeBlockContent.length > 0) {
      const codeText = codeBlockContent.join('\n');
      requests.push({
        insertText: {
          location: { index: currentIndex },
          text: codeText + '\n',
        },
      });
      requests.push({
        updateTextStyle: {
          range: {
            startIndex: currentIndex,
            endIndex: currentIndex + codeText.length,
          },
          textStyle: {
            weightedFontFamily: {
              fontFamily: 'Courier New',
            },
          },
          fields: 'weightedFontFamily',
        },
      });
    }

    return requests;
  }

  /**
   * Parse inline markdown formatting (bold, italic, code, links)
   * Handles nested formatting by parsing in layers
   */
  private parseInlineMarkdown(text: string): { text: string; textRuns: Array<{ start: number; end: number; bold?: boolean; italic?: boolean; code?: boolean; link?: string }> } {
    let plainText = '';
    const textRuns: Array<{ start: number; end: number; bold?: boolean; italic?: boolean; code?: boolean; link?: string }> = [];
    
    let i = 0;
    
    while (i < text.length) {
      // Check for code backticks (inline code) - highest priority
      if (text[i] === '`' && i + 1 < text.length) {
        const endIndex = text.indexOf('`', i + 1);
        if (endIndex !== -1) {
          const codeText = text.substring(i + 1, endIndex);
          const start = plainText.length;
          plainText += codeText;
          const end = plainText.length;
          textRuns.push({ start, end, code: true });
          i = endIndex + 1;
          continue;
        }
      }

      // Check for links [text](url) - parse link text for nested formatting
      const linkMatch = text.substring(i).match(/^\[([^\]]+)\]\(([^)]+)\)/);
      if (linkMatch) {
        const linkText = linkMatch[1];
        const linkUrl = linkMatch[2];
        const linkStart = plainText.length;
        
        // Parse the link text for nested formatting
        const { text: parsedLinkText, textRuns: linkTextRuns } = this.parseInlineMarkdown(linkText);
        plainText += parsedLinkText;
        const linkEnd = plainText.length;
        
        // Add link formatting to the entire link text
        textRuns.push({ start: linkStart, end: linkEnd, link: linkUrl });
        
        // Add nested formatting from link text, adjusted for position
        for (const run of linkTextRuns) {
          if (run.code) continue; // Code formatting takes precedence
          textRuns.push({
            start: linkStart + run.start,
            end: linkStart + run.end,
            bold: run.bold,
            italic: run.italic,
            link: linkUrl, // Keep link on nested formatting
          });
        }
        
        i += linkMatch[0].length;
        continue;
      }

      // Check for bold **text** or __text__
      const boldMatch = text.substring(i).match(/^(\*\*|__)([^*_\n]+?)\1/);
      if (boldMatch) {
        const boldText = boldMatch[2];
        const boldStart = plainText.length;
        
        // Parse nested formatting in bold text
        const { text: parsedBoldText, textRuns: boldTextRuns } = this.parseInlineMarkdown(boldText);
        plainText += parsedBoldText;
        const boldEnd = plainText.length;
        
        // Add bold formatting to the entire text
        textRuns.push({ start: boldStart, end: boldEnd, bold: true });
        
        // Add nested formatting, adjusted for position
        for (const run of boldTextRuns) {
          if (run.code) continue; // Code takes precedence
          textRuns.push({
            start: boldStart + run.start,
            end: boldStart + run.end,
            bold: true, // Keep bold on nested formatting
            italic: run.italic,
            link: run.link,
          });
        }
        
        i += boldMatch[0].length;
        continue;
      }

      // Check for italic *text* or _text_ (but not if it's part of bold)
      const italicMatch = text.substring(i).match(/^([*_])([^*_\n]+?)\1/);
      if (italicMatch && italicMatch[1] !== '**' && italicMatch[1] !== '__') {
        const italicText = italicMatch[2];
        const italicStart = plainText.length;
        
        // Parse nested formatting in italic text
        const { text: parsedItalicText, textRuns: italicTextRuns } = this.parseInlineMarkdown(italicText);
        plainText += parsedItalicText;
        const italicEnd = plainText.length;
        
        // Add italic formatting to the entire text
        textRuns.push({ start: italicStart, end: italicEnd, italic: true });
        
        // Add nested formatting, adjusted for position
        for (const run of italicTextRuns) {
          if (run.code) continue; // Code takes precedence
          textRuns.push({
            start: italicStart + run.start,
            end: italicStart + run.end,
            italic: true, // Keep italic on nested formatting
            bold: run.bold,
            link: run.link,
          });
        }
        
        i += italicMatch[0].length;
        continue;
      }

      // Regular character
      plainText += text[i];
      i++;
    }

    return { text: plainText, textRuns };
  }

  /**
   * List documents
   */
  async listDocuments(query?: string, maxResults: number = 10): Promise<DocumentInfo[]> {
    await this.ensureInitialized();
    if (!this.drive) throw new Error('Drive service not initialized');

    let q = "mimeType='application/vnd.google-apps.document' and trashed=false";
    if (query) {
      q += ` and name contains '${query}'`;
    }

    const response = await this.drive.files.list({
      q,
      pageSize: maxResults,
      fields: 'files(id, name, createdTime, modifiedTime, webViewLink)',
      orderBy: 'modifiedTime desc',
    });

    return (response.data.files || []).map((file: drive_v3.Schema$File) => ({
      id: file.id!,
      title: file.name!,
      url: file.webViewLink || `https://docs.google.com/document/d/${file.id}/edit`,
      createdTime: file.createdTime,
      modifiedTime: file.modifiedTime,
    }));
  }

  /**
   * Get document content
   */
  async getDocument(documentId: string): Promise<DocumentContent> {
    await this.ensureInitialized();
    if (!this.docs) throw new Error('Docs service not initialized');

    const response = await this.docs.documents.get({ documentId });
    const title = response.data.title || 'Untitled';
    
    // Extract text content
    let content = '';
    if (response.data.body?.content) {
      for (const element of response.data.body.content) {
        if (element.paragraph) {
          for (const textElement of element.paragraph.elements || []) {
            if (textElement.textRun) {
              content += textElement.textRun.content || '';
            }
          }
        }
      }
    }

    return {
      id: documentId,
      title,
      content: content.trim(),
    };
  }

  /**
   * Update document title
   */
  async updateDocumentTitle(documentId: string, title: string): Promise<void> {
    await this.ensureInitialized();
    if (!this.drive) throw new Error('Drive service not initialized');

    await this.drive.files.update({
      fileId: documentId,
      requestBody: {
        name: title,
      },
    });
  }

  /**
   * Delete document
   */
  async deleteDocument(documentId: string): Promise<void> {
    await this.ensureInitialized();
    if (!this.drive) throw new Error('Drive service not initialized');

    await this.drive.files.delete({
      fileId: documentId,
    });
  }
}


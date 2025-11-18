#!/usr/bin/env node

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  ListResourcesRequestSchema,
  ReadResourceRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import { GoogleDocsService } from './google-docs-service.js';
import * as dotenv from 'dotenv';

dotenv.config();

const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || '';
const GOOGLE_CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET || '';
const GOOGLE_REDIRECT_URI = process.env.GOOGLE_REDIRECT_URI || 'http://localhost:3000/oauth2callback';

class GoogleDocsMCPServer {
  private server: Server;
  private docsService: GoogleDocsService;

  constructor() {
    this.server = new Server(
      {
        name: 'google-docs-mcp-server',
        version: '1.0.0',
      },
      {
        capabilities: {
          tools: {},
          resources: {},
        },
      }
    );

    this.docsService = new GoogleDocsService(
      GOOGLE_CLIENT_ID,
      GOOGLE_CLIENT_SECRET,
      GOOGLE_REDIRECT_URI
    );

    this.setupHandlers();
  }

  private setupHandlers() {
    // List available tools
    this.server.setRequestHandler(ListToolsRequestSchema, async () => ({
      tools: [
        {
          name: 'create_document',
          description: 'Create a new Google Doc with a title',
          inputSchema: {
            type: 'object',
            properties: {
              title: {
                type: 'string',
                description: 'The title of the document to create',
              },
              folderId: {
                type: 'string',
                description: 'Optional folder ID where to create the document',
              },
            },
            required: ['title'],
          },
        },
        {
          name: 'write_to_document',
          description: 'Write content to a Google Doc. Can append or replace content.',
          inputSchema: {
            type: 'object',
            properties: {
              documentId: {
                type: 'string',
                description: 'The ID of the document to write to',
              },
              content: {
                type: 'string',
                description: 'The content to write (supports markdown-like formatting)',
              },
              mode: {
                type: 'string',
                enum: ['append', 'replace'],
                description: 'Whether to append to or replace existing content',
                default: 'append',
              },
            },
            required: ['documentId', 'content'],
          },
        },
        {
          name: 'list_documents',
          description: 'List Google Docs in the user\'s Drive',
          inputSchema: {
            type: 'object',
            properties: {
              query: {
                type: 'string',
                description: 'Optional search query to filter documents',
              },
              maxResults: {
                type: 'number',
                description: 'Maximum number of results to return',
                default: 10,
              },
            },
          },
        },
        {
          name: 'get_document',
          description: 'Get the content of a specific Google Doc',
          inputSchema: {
            type: 'object',
            properties: {
              documentId: {
                type: 'string',
                description: 'The ID of the document to retrieve',
              },
            },
            required: ['documentId'],
          },
        },
        {
          name: 'update_document_title',
          description: 'Update the title of a Google Doc',
          inputSchema: {
            type: 'object',
            properties: {
              documentId: {
                type: 'string',
                description: 'The ID of the document',
              },
              title: {
                type: 'string',
                description: 'The new title',
              },
            },
            required: ['documentId', 'title'],
          },
        },
        {
          name: 'delete_document',
          description: 'Delete a Google Doc',
          inputSchema: {
            type: 'object',
            properties: {
              documentId: {
                type: 'string',
                description: 'The ID of the document to delete',
              },
            },
            required: ['documentId'],
          },
        },
        {
          name: 'publish_markdown_file',
          description: 'Read a markdown file and publish it to Google Docs. Creates a new document with the markdown content converted to Google Docs format.',
          inputSchema: {
            type: 'object',
            properties: {
              filePath: {
                type: 'string',
                description: 'Path to the markdown file to publish (absolute or relative to workspace)',
              },
              title: {
                type: 'string',
                description: 'Optional title for the document. If not provided, uses filename or first H1 heading.',
              },
              folderId: {
                type: 'string',
                description: 'Optional folder ID where to create the document',
              },
            },
            required: ['filePath'],
          },
        },
        {
          name: 'publish_markdown_content',
          description: 'Publish markdown content directly to a new Google Doc. Converts markdown formatting to Google Docs format.',
          inputSchema: {
            type: 'object',
            properties: {
              content: {
                type: 'string',
                description: 'The markdown content to publish',
              },
              title: {
                type: 'string',
                description: 'Title for the document. If not provided, extracts from first H1 heading or uses "Untitled Document"',
              },
              folderId: {
                type: 'string',
                description: 'Optional folder ID where to create the document',
              },
            },
            required: ['content'],
          },
        },
      ],
    }));

    // Handle tool calls
    this.server.setRequestHandler(CallToolRequestSchema, async (request) => {
      const { name, arguments: args } = request.params;

      try {
        switch (name) {
          case 'create_document': {
            const { title, folderId } = args as { title: string; folderId?: string };
            const doc = await this.docsService.createDocument(title, folderId);
            return {
              content: [
                {
                  type: 'text',
                  text: JSON.stringify({
                    success: true,
                    documentId: doc.id,
                    title: doc.title,
                    url: doc.url,
                  }, null, 2),
                },
              ],
            };
          }

          case 'write_to_document': {
            const { documentId, content, mode } = args as {
              documentId: string;
              content: string;
              mode?: 'append' | 'replace';
            };
            await this.docsService.writeToDocument(documentId, content, mode || 'append');
            return {
              content: [
                {
                  type: 'text',
                  text: JSON.stringify({
                    success: true,
                    message: `Content ${mode === 'replace' ? 'replaced' : 'appended'} successfully`,
                  }, null, 2),
                },
              ],
            };
          }

          case 'list_documents': {
            const { query, maxResults } = args as {
              query?: string;
              maxResults?: number;
            };
            const docs = await this.docsService.listDocuments(query, maxResults || 10);
            return {
              content: [
                {
                  type: 'text',
                  text: JSON.stringify(docs, null, 2),
                },
              ],
            };
          }

          case 'get_document': {
            const { documentId } = args as { documentId: string };
            const content = await this.docsService.getDocument(documentId);
            return {
              content: [
                {
                  type: 'text',
                  text: JSON.stringify(content, null, 2),
                },
              ],
            };
          }

          case 'update_document_title': {
            const { documentId, title } = args as { documentId: string; title: string };
            await this.docsService.updateDocumentTitle(documentId, title);
            return {
              content: [
                {
                  type: 'text',
                  text: JSON.stringify({
                    success: true,
                    message: 'Title updated successfully',
                  }, null, 2),
                },
              ],
            };
          }

          case 'delete_document': {
            const { documentId } = args as { documentId: string };
            await this.docsService.deleteDocument(documentId);
            return {
              content: [
                {
                  type: 'text',
                  text: JSON.stringify({
                    success: true,
                    message: 'Document deleted successfully',
                  }, null, 2),
                },
              ],
            };
          }

          case 'publish_markdown_file': {
            const { filePath, title, folderId } = args as {
              filePath: string;
              title?: string;
              folderId?: string;
            };
            const doc = await this.docsService.publishMarkdownFile(filePath, title, folderId);
            return {
              content: [
                {
                  type: 'text',
                  text: JSON.stringify({
                    success: true,
                    message: 'Markdown file published successfully',
                    documentId: doc.id,
                    title: doc.title,
                    url: doc.url,
                  }, null, 2),
                },
              ],
            };
          }

          case 'publish_markdown_content': {
            const { content, title, folderId } = args as {
              content: string;
              title?: string;
              folderId?: string;
            };
            const doc = await this.docsService.publishMarkdownContent(content, title || '', folderId);
            return {
              content: [
                {
                  type: 'text',
                  text: JSON.stringify({
                    success: true,
                    message: 'Markdown content published successfully',
                    documentId: doc.id,
                    title: doc.title,
                    url: doc.url,
                  }, null, 2),
                },
              ],
            };
          }

          default:
            throw new Error(`Unknown tool: ${name}`);
        }
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : String(error);
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify({
                success: false,
                error: errorMessage,
              }, null, 2),
            },
          ],
          isError: true,
        };
      }
    });

    // List resources (documents as resources)
    this.server.setRequestHandler(ListResourcesRequestSchema, async () => {
      const docs = await this.docsService.listDocuments(undefined, 50);
      return {
        resources: docs.map((doc) => ({
          uri: `gdocs://${doc.id}`,
          name: doc.title,
          description: `Google Doc: ${doc.title}`,
          mimeType: 'application/vnd.google-apps.document',
        })),
      };
    });

    // Read resource (document content)
    this.server.setRequestHandler(ReadResourceRequestSchema, async (request) => {
      const uri = request.params.uri;
      const match = uri.match(/^gdocs:\/\/(.+)$/);
      if (!match) {
        throw new Error(`Invalid resource URI: ${uri}`);
      }
      const documentId = match[1];
      const content = await this.docsService.getDocument(documentId);
      return {
        contents: [
          {
            uri,
            mimeType: 'text/plain',
            text: JSON.stringify(content, null, 2),
          },
        ],
      };
    });
  }

  async run() {
    const transport = new StdioServerTransport();
    await this.server.connect(transport);
    console.error('Google Docs MCP server running on stdio');
  }
}

const server = new GoogleDocsMCPServer();
server.run().catch(console.error);


# Google Docs MCP Server

An MCP (Model Context Protocol) server that enables writing documentation directly to Google Docs workspace.

## Features

- ✅ Create new Google Docs
- ✅ **Publish markdown files directly to Google Docs** (NEW!)
- ✅ **Publish markdown content from Cursor** (NEW!)
- ✅ Full markdown support: headings, bold, italic, code blocks, links, lists, blockquotes
- ✅ Write content to documents (supports markdown formatting)
- ✅ List and search documents
- ✅ Read document content
- ✅ Update document titles
- ✅ Delete documents
- ✅ Append or replace content modes

## Prerequisites

- Node.js 18+ and npm
- A Google Cloud Project with Google Docs API and Drive API enabled
- OAuth 2.0 credentials from Google Cloud Console

## Setup

### 1. Google Cloud Setup

1. Go to [Google Cloud Console](https://console.cloud.google.com/)
2. Create a new project or select an existing one
3. Enable the following APIs:
   - Google Docs API
   - Google Drive API
4. Create OAuth 2.0 credentials:
   - Go to **APIs & Services** → **Credentials**
   - Click **Create Credentials** → **OAuth client ID**
   - Choose **Desktop app** as the application type
   - Download the credentials JSON file

### 2. Install Dependencies

```bash
npm install
```

### 3. Configure Environment Variables

Create a `.env` file in the root directory:

```env
GOOGLE_CLIENT_ID=your_client_id_here
GOOGLE_CLIENT_SECRET=your_client_secret_here
GOOGLE_REDIRECT_URI=http://localhost:3000/oauth2callback
```

You can extract these values from the OAuth credentials JSON file you downloaded:
- `GOOGLE_CLIENT_ID` → `installed.client_id`
- `GOOGLE_CLIENT_SECRET` → `installed.client_secret`

Alternatively, you can save the entire credentials JSON as `credentials.json` in the root directory, and the server will use it automatically.

### 4. Authenticate

Run the authentication setup script:

```bash
npm run setup
```

This will:
1. Generate an authorization URL
2. Open it in your browser (or copy/paste it)
3. Authorize the application
4. Copy the authorization code from the redirect URL
5. Paste it into the terminal
6. Save the token to `token.json`

### 5. Build

```bash
npm run build
```

## Usage

### Running the MCP Server

The server communicates via stdio (standard input/output), which is how MCP servers work:

```bash
node dist/index.js
```

### Configuring in Cursor

To use this MCP server in Cursor:

1. Open Cursor Settings
2. Go to **Features** → **Model Context Protocol**
3. Add a new MCP server with:
   - **Name**: `google-docs`
   - **Command**: `node`
   - **Args**: `["/absolute/path/to/ProductDocs/dist/index.js"]`
   - Or if using npm: `npm` with args `["run", "start"]` (from the project directory)

### Available Tools

Once configured, you can use these tools in Cursor:

#### `publish_markdown_file` ⭐ NEW!
**Publish a markdown file from your workspace to Google Docs.** This is the easiest way to publish documentation!

```json
{
  "filePath": "/path/to/your/document.md",
  "title": "Optional Custom Title",
  "folderId": "optional_folder_id"
}
```

**Example usage in Cursor:**
- Write your documentation in a `.md` file in Cursor
- Use the MCP tool: `publish_markdown_file` with the file path
- The document will be created in Google Docs with all markdown formatting converted!

#### `publish_markdown_content` ⭐ NEW!
**Publish markdown content directly to Google Docs.** Perfect for publishing content you're writing in Cursor.

```json
{
  "content": "# My Document\n\nThis is **bold** and *italic* text.\n\n## Features\n\n- Feature 1\n- Feature 2",
  "title": "My Document Title",
  "folderId": "optional_folder_id"
}
```

#### `create_document`
Create a new Google Doc.

```json
{
  "title": "My New Document",
  "folderId": "optional_folder_id"
}
```

#### `write_to_document`
Write content to a document. Supports full markdown syntax (see below).

```json
{
  "documentId": "document_id_here",
  "content": "# My Document\n\nThis is some content.\n\n## Section\n\n- Item 1\n- Item 2",
  "mode": "append" // or "replace"
}
```

#### `list_documents`
List your Google Docs.

```json
{
  "query": "optional search query",
  "maxResults": 10
}
```

#### `get_document`
Get the content of a specific document.

```json
{
  "documentId": "document_id_here"
}
```

#### `update_document_title`
Update a document's title.

```json
{
  "documentId": "document_id_here",
  "title": "New Title"
}
```

#### `delete_document`
Delete a document.

```json
{
  "documentId": "document_id_here"
}
```

## Markdown Support

The MCP server supports comprehensive markdown formatting:

### Supported Markdown Features

- **Headings**: `# H1`, `## H2`, `### H3`, `#### H4`, `##### H5`, `###### H6`
- **Bold**: `**bold text**` or `__bold text__`
- **Italic**: `*italic text*` or `_italic text_`
- **Inline Code**: `` `code` ``
- **Code Blocks**: 
  ````
  ```language
  code here
  ```
  ````
- **Links**: `[link text](https://url.com)`
- **Bullet Lists**: `- item` or `* item` or `+ item`
- **Numbered Lists**: `1. item`
- **Blockquotes**: `> quoted text`
- **Horizontal Rules**: `---` or `***` or `___`

### Example Markdown Document

```markdown
# My Product Documentation

This is a **bold** statement and this is *italic* text.

## Features

Here are the key features:

1. Feature one
2. Feature two
3. Feature three

### Code Example

Here's some `inline code` and a code block:

```javascript
function hello() {
  console.log("Hello, World!");
}
```

### Links

Check out [Google](https://google.com) for more info.

> This is a blockquote with important information.
```

## Development

```bash
# Development mode (with hot reload)
npm run dev

# Build
npm run build

# Run built version
npm start
```

## Troubleshooting

### Authentication Issues

If you get authentication errors:
1. Delete `token.json` and re-run the setup script
2. Make sure your OAuth credentials are correct
3. Ensure the redirect URI matches in both `.env` and Google Cloud Console

### Token Refresh

The server automatically refreshes tokens when needed. If you encounter persistent auth errors, re-authenticate using the setup script.

### API Quotas

Google APIs have rate limits. If you hit quota limits, wait a bit and try again.

## License

MIT


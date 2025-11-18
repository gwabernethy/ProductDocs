#!/usr/bin/env node

/**
 * Setup script to authenticate with Google APIs
 * Run this once to set up OAuth authentication
 */

import { GoogleDocsService } from './google-docs-service.js';
import * as readline from 'readline';
import * as dotenv from 'dotenv';

dotenv.config();

const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || '';
const GOOGLE_CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET || '';
const GOOGLE_REDIRECT_URI = process.env.GOOGLE_REDIRECT_URI || 'http://localhost:3000/oauth2callback';

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
});

function question(prompt: string): Promise<string> {
  return new Promise((resolve) => {
    rl.question(prompt, resolve);
  });
}

async function main() {
  console.log('Google Docs MCP Server - Authentication Setup\n');

  if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET) {
    console.error('Error: GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must be set in .env file');
    console.error('Please follow the setup instructions in README.md');
    process.exit(1);
  }

  const service = new GoogleDocsService(
    GOOGLE_CLIENT_ID,
    GOOGLE_CLIENT_SECRET,
    GOOGLE_REDIRECT_URI
  );

  const authUrl = service.getAuthUrl();
  console.log('Please visit this URL to authorize the application:');
  console.log('\n' + authUrl + '\n');
  console.log('After authorization, you will be redirected to a page.');
  console.log('Copy the "code" parameter from the URL and paste it below.\n');

  const code = await question('Enter the authorization code: ');

  try {
    await service.getToken(code.trim());
    console.log('\n✓ Authentication successful! Token saved to token.json');
    console.log('You can now use the MCP server.');
  } catch (error) {
    console.error('\n✗ Authentication failed:', error);
    process.exit(1);
  }

  rl.close();
}

main().catch(console.error);


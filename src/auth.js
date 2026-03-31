/**
 * Shared Google authentication — lazy singleton for Sheets + Drive.
 *
 * Reads GOOGLE_SERVICE_ACCOUNT_KEY (base64-encoded JSON) from env.
 * Initialises a single GoogleAuth with the union of Sheets and Drive scopes.
 */

import { sheets as sheetsApi } from '@googleapis/sheets';
import { drive as driveApi } from '@googleapis/drive';
import { GoogleAuth } from 'google-auth-library';

let _auth = null;
let _sheets = null;
let _drive = null;

/**
 * Get or create the shared GoogleAuth instance.
 * @returns {GoogleAuth}
 */
function getAuth() {
  if (_auth) return _auth;

  const key_b64 = process.env.GOOGLE_SERVICE_ACCOUNT_KEY;
  if (!key_b64) {
    throw new Error('GOOGLE_SERVICE_ACCOUNT_KEY is not configured');
  }

  const key_json = JSON.parse(Buffer.from(key_b64, 'base64').toString('utf8'));

  _auth = new GoogleAuth({
    credentials: key_json,
    scopes: [
      'https://www.googleapis.com/auth/spreadsheets',
      'https://www.googleapis.com/auth/drive',
    ],
  });

  return _auth;
}

/**
 * Get or create the Google Sheets API client (v4).
 */
export function getSheetsClient() {
  if (_sheets) return _sheets;
  _sheets = sheetsApi({ version: 'v4', auth: getAuth() });
  return _sheets;
}

/**
 * Get or create the Google Drive API client (v3).
 */
export function getDriveClient() {
  if (_drive) return _drive;
  _drive = driveApi({ version: 'v3', auth: getAuth() });
  return _drive;
}

/**
 * Reset all cached clients. Used in tests.
 */
export function resetClients() {
  _auth = null;
  _sheets = null;
  _drive = null;
}

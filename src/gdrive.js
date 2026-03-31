/**
 * Google Drive API client — list, download, and upload operations.
 *
 * Requires env var: GOOGLE_SERVICE_ACCOUNT_KEY (via auth.js)
 */

import { getDriveClient } from './auth.js';
import { Readable } from 'node:stream';

// ---------------------------------------------------------------------------
// List
// ---------------------------------------------------------------------------

/**
 * List files in a Google Drive folder.
 *
 * @param {string} folder_id — The Drive folder ID
 * @param {object} [opts]
 * @param {number} [opts.page_size=100] — Max results per page
 * @param {string} [opts.mime_type] — Filter by MIME type (e.g. 'application/pdf')
 * @param {string} [opts.page_token] — Token for next page
 * @returns {Promise<{ files: Array<{ id: string, name: string, mimeType: string, size: string, createdTime: string, modifiedTime: string }>, nextPageToken: string | null }>}
 */
export async function listFiles(folder_id, opts = {}) {
  const client = getDriveClient();
  const { page_size = 100, mime_type, page_token } = opts;

  let q = `'${folder_id}' in parents and trashed = false`;
  if (mime_type) {
    q += ` and mimeType = '${mime_type}'`;
  }

  const res = await client.files.list({
    q,
    pageSize: page_size,
    pageToken: page_token,
    fields: 'nextPageToken, files(id, name, mimeType, size, createdTime, modifiedTime)',
    orderBy: 'name',
  });

  return {
    files: res.data.files || [],
    nextPageToken: res.data.nextPageToken || null,
  };
}

/**
 * List ALL files in a folder (auto-paginates).
 *
 * @param {string} folder_id
 * @param {object} [opts]
 * @param {string} [opts.mime_type] — Filter by MIME type
 * @returns {Promise<Array<{ id: string, name: string, mimeType: string, size: string, createdTime: string, modifiedTime: string }>>}
 */
export async function listAllFiles(folder_id, opts = {}) {
  const all_files = [];
  let page_token = undefined;

  do {
    const result = await listFiles(folder_id, { ...opts, page_token });
    all_files.push(...result.files);
    page_token = result.nextPageToken;
  } while (page_token);

  return all_files;
}

// ---------------------------------------------------------------------------
// Download
// ---------------------------------------------------------------------------

/**
 * Download a file by ID and return its contents as a Buffer.
 *
 * @param {string} file_id
 * @returns {Promise<Buffer>}
 */
export async function downloadFile(file_id) {
  const client = getDriveClient();
  const res = await client.files.get(
    { fileId: file_id, alt: 'media' },
    { responseType: 'arraybuffer' },
  );
  return Buffer.from(res.data);
}

/**
 * Get file metadata without downloading the content.
 *
 * @param {string} file_id
 * @returns {Promise<{ id: string, name: string, mimeType: string, size: string, createdTime: string, modifiedTime: string, parents: string[] }>}
 */
export async function getFileMeta(file_id) {
  const client = getDriveClient();
  const res = await client.files.get({
    fileId: file_id,
    fields: 'id, name, mimeType, size, createdTime, modifiedTime, parents',
  });
  return res.data;
}

// ---------------------------------------------------------------------------
// Upload
// ---------------------------------------------------------------------------

/**
 * Upload a file to a Drive folder.
 *
 * @param {string} folder_id — Target folder ID
 * @param {string} file_name — Name for the file in Drive
 * @param {Buffer} buffer — File contents
 * @param {string} mime_type — e.g. 'application/pdf', 'application/json'
 * @returns {Promise<{ id: string, name: string, webViewLink: string }>}
 */
export async function uploadFile(folder_id, file_name, buffer, mime_type) {
  const client = getDriveClient();
  const res = await client.files.create({
    requestBody: {
      name: file_name,
      parents: [folder_id],
    },
    media: {
      mimeType: mime_type,
      body: Readable.from(buffer),
    },
    fields: 'id, name, webViewLink',
  });
  return res.data;
}

/**
 * Upload a file, replacing an existing file if one with the same name exists
 * in the folder. If no match is found, creates a new file.
 *
 * @param {string} folder_id
 * @param {string} file_name
 * @param {Buffer} buffer
 * @param {string} mime_type
 * @returns {Promise<{ id: string, name: string, webViewLink: string, replaced: boolean }>}
 */
export async function upsertFile(folder_id, file_name, buffer, mime_type) {
  const client = getDriveClient();

  // Check for existing file with same name
  const existing = await client.files.list({
    q: `'${folder_id}' in parents and name = '${file_name}' and trashed = false`,
    fields: 'files(id)',
    pageSize: 1,
  });

  const existing_id = existing.data.files?.[0]?.id;

  if (existing_id) {
    // Update existing file content
    const res = await client.files.update({
      fileId: existing_id,
      media: {
        mimeType: mime_type,
        body: Readable.from(buffer),
      },
      fields: 'id, name, webViewLink',
    });
    return { ...res.data, replaced: true };
  }

  const result = await uploadFile(folder_id, file_name, buffer, mime_type);
  return { ...result, replaced: false };
}

/**
 * Google Sheets API client — read, write, and sheet management.
 *
 * Merged superset of worker-nowapps and worker-agilitas versions.
 *
 * Requires env var: GOOGLE_SERVICE_ACCOUNT_KEY (via auth.js)
 */

import { getSheetsClient } from './auth.js';

// ---------------------------------------------------------------------------
// Read operations
// ---------------------------------------------------------------------------

/**
 * Fetch a range from a Google Sheet as a 2D array.
 *
 * @param {string} spreadsheet_id
 * @param {string} range — Sheet name or A1 range (e.g. 'Tagging' or 'Tagging!A1:D')
 * @returns {Promise<any[][]>}
 */
export async function fetchSheet(spreadsheet_id, range) {
  const client = getSheetsClient();

  // Quote tab names with spaces (Google Sheets API requires single quotes)
  if (range.includes(' ') && !range.startsWith("'") && !range.includes('!')) {
    range = `'${range}'`;
  }

  const response = await client.spreadsheets.values.get({
    spreadsheetId: spreadsheet_id,
    range,
    valueRenderOption: 'UNFORMATTED_VALUE',
    dateTimeRenderOption: 'FORMATTED_STRING',
  });
  return response.data.values || [];
}

/**
 * Fetch a sheet tab as an array of objects (first row = headers, normalised to snake_case).
 *
 * @param {string} spreadsheet_id
 * @param {string} tab_name
 * @returns {Promise<Record<string, any>[]>}
 */
export async function fetchSheetRows(spreadsheet_id, tab_name) {
  const rows = await fetchSheet(spreadsheet_id, tab_name);
  if (rows.length < 2) return [];

  const headers = rows[0].map(normaliseHeader);
  return rows.slice(1)
    .filter((row) => row.some((cell) => cell !== '' && cell != null))
    .map((row) => {
      const obj = {};
      for (let i = 0; i < headers.length; i++) {
        obj[headers[i]] = row[i] ?? null;
      }
      return obj;
    });
}

/**
 * Fetch spreadsheet metadata (title + sheet tab names + details).
 *
 * @param {string} spreadsheet_id
 * @returns {Promise<{ title: string, sheets: string[], sheet_details: Array<{ title: string, sheetId: number, columnCount: number }> }>}
 */
export async function fetchSheetMeta(spreadsheet_id) {
  const client = getSheetsClient();
  const response = await client.spreadsheets.get({
    spreadsheetId: spreadsheet_id,
    fields: 'properties.title,sheets.properties(title,sheetId,gridProperties)',
  });
  return {
    title: response.data.properties.title,
    sheets: response.data.sheets.map((s) => s.properties.title),
    sheet_details: response.data.sheets.map((s) => ({
      title: s.properties.title,
      sheetId: s.properties.sheetId,
      columnCount: s.properties.gridProperties?.columnCount ?? 26,
    })),
  };
}

// ---------------------------------------------------------------------------
// Write operations
// ---------------------------------------------------------------------------

/**
 * Append rows to a sheet tab. Each row is an object whose keys match the
 * header names (original casing — not snake_case).
 *
 * @param {string} spreadsheet_id
 * @param {string} tab_name
 * @param {Record<string, any>[]} rows — Array of objects to append
 * @param {string[]} headers — Fallback column headers (used only if sheet has no header row)
 * @returns {Promise<{ updated_rows: number }>}
 */
export async function appendRows(spreadsheet_id, tab_name, rows, headers) {
  if (!rows.length) return { updated_rows: 0 };

  const client = getSheetsClient();

  // Read actual sheet headers to ensure correct column mapping
  const header_row = await fetchSheet(spreadsheet_id, `${tab_name}!1:1`);
  const actual_headers = header_row[0] || headers;

  const values = rows.map((row) =>
    actual_headers.map((h) => row[h] ?? row[normaliseHeader(h)] ?? '')
  );

  const response = await client.spreadsheets.values.append({
    spreadsheetId: spreadsheet_id,
    range: `${tab_name}!A1`,
    valueInputOption: 'USER_ENTERED',
    insertDataOption: 'INSERT_ROWS',
    requestBody: { values },
  });

  return { updated_rows: response.data.updates?.updatedRows ?? rows.length };
}

/**
 * Update a single row by finding it via a key column value, then overwriting the row.
 *
 * @param {string} spreadsheet_id
 * @param {string} tab_name
 * @param {string} key_column — Header name of the lookup column (e.g. 'file_hash')
 * @param {string} key_value — Value to match in the key column
 * @param {Record<string, any>} updates — Fields to update (merged into existing row)
 * @returns {Promise<{ found: boolean, row_number: number | null }>}
 */
export async function updateRow(spreadsheet_id, tab_name, key_column, key_value, updates) {
  const raw_rows = await fetchSheet(spreadsheet_id, tab_name);
  if (raw_rows.length < 2) return { found: false, row_number: null };

  const headers = raw_rows[0];
  const key_index = headers.findIndex(
    (h) => normaliseHeader(h) === normaliseHeader(key_column)
  );
  if (key_index === -1) return { found: false, row_number: null };

  // Find the row (1-indexed in sheets, +1 for header)
  const data_rows = raw_rows.slice(1);
  const row_offset = data_rows.findIndex((row) => String(row[key_index]) === String(key_value));
  if (row_offset === -1) return { found: false, row_number: null };

  const row_number = row_offset + 2; // +1 header, +1 zero-index
  const existing_row = data_rows[row_offset];

  // Merge updates into existing row
  const updated_values = headers.map((h, i) => {
    const snake = normaliseHeader(h);
    if (snake in updates) return updates[snake];
    if (h in updates) return updates[h];
    return existing_row[i] ?? '';
  });

  const client = getSheetsClient();
  await client.spreadsheets.values.update({
    spreadsheetId: spreadsheet_id,
    range: `${tab_name}!A${row_number}`,
    valueInputOption: 'USER_ENTERED',
    requestBody: { values: [updated_values] },
  });

  return { found: true, row_number };
}

/**
 * Find a row by key column value and return it as an object.
 *
 * @param {string} spreadsheet_id
 * @param {string} tab_name
 * @param {string} key_column
 * @param {string} key_value
 * @returns {Promise<Record<string, any> | null>}
 */
export async function findRow(spreadsheet_id, tab_name, key_column, key_value) {
  const raw_rows = await fetchSheet(spreadsheet_id, tab_name);
  if (raw_rows.length < 2) return null;

  const headers = raw_rows[0].map(normaliseHeader);
  const key_index = headers.indexOf(normaliseHeader(key_column));
  if (key_index === -1) return null;

  const match = raw_rows.slice(1).find((row) => String(row[key_index]) === String(key_value));
  if (!match) return null;

  const obj = {};
  for (let i = 0; i < headers.length; i++) {
    obj[headers[i]] = match[i] ?? null;
  }
  return obj;
}

// ---------------------------------------------------------------------------
// Sheet management
// ---------------------------------------------------------------------------

/**
 * Create sheet tabs (if they don't already exist) and set header rows.
 * Auto-evolves schema by appending missing columns to existing tabs.
 *
 * @param {string} spreadsheet_id
 * @param {Record<string, string[]>} sheet_definitions — { tab_name: [headers] }
 * @returns {Promise<{ created: string[], skipped: string[] }>}
 */
export async function ensureSheets(spreadsheet_id, sheet_definitions) {
  const client = getSheetsClient();
  const meta = await fetchSheetMeta(spreadsheet_id);
  const existing = new Set(meta.sheets);

  const created = [];
  const skipped = [];

  for (const [tab_name, headers] of Object.entries(sheet_definitions)) {
    if (existing.has(tab_name)) {
      // Check if header row needs new columns appended
      const header_row = await fetchSheet(spreadsheet_id, `${tab_name}!1:1`);
      const actual_headers = header_row[0] || [];
      const actual_set = new Set(actual_headers);
      const missing = headers.filter((h) => !actual_set.has(h));

      if (missing.length > 0) {
        const start_col = actual_headers.length;
        const required_cols = start_col + missing.length;

        // Expand grid if needed
        const detail = meta.sheet_details.find((s) => s.title === tab_name);
        if (detail && detail.columnCount < required_cols) {
          await client.spreadsheets.batchUpdate({
            spreadsheetId: spreadsheet_id,
            requestBody: {
              requests: [{
                updateSheetProperties: {
                  properties: {
                    sheetId: detail.sheetId,
                    gridProperties: { columnCount: required_cols },
                  },
                  fields: 'gridProperties.columnCount',
                },
              }],
            },
          });
        }

        // Append missing headers to the end of row 1
        const col_letter = start_col < 26
          ? String.fromCharCode(65 + start_col)
          : String.fromCharCode(64 + Math.floor(start_col / 26)) + String.fromCharCode(65 + (start_col % 26));
        await client.spreadsheets.values.update({
          spreadsheetId: spreadsheet_id,
          range: `${tab_name}!${col_letter}1`,
          valueInputOption: 'RAW',
          requestBody: { values: [missing] },
        });
        console.log(`[gsheet] Added ${missing.length} new headers to ${tab_name}: ${missing.join(', ')}`);
      }

      skipped.push(tab_name);
      continue;
    }

    // Create the sheet tab
    await client.spreadsheets.batchUpdate({
      spreadsheetId: spreadsheet_id,
      requestBody: {
        requests: [{ addSheet: { properties: { title: tab_name } } }],
      },
    });

    // Write header row
    await client.spreadsheets.values.update({
      spreadsheetId: spreadsheet_id,
      range: `${tab_name}!A1`,
      valueInputOption: 'RAW',
      requestBody: { values: [headers] },
    });

    created.push(tab_name);
  }

  return { created, skipped };
}

/**
 * Ensure a single tab exists in the spreadsheet. Creates it if missing.
 *
 * @param {string} spreadsheet_id
 * @param {string} tab_name
 */
export async function ensureTab(spreadsheet_id, tab_name) {
  const meta = await fetchSheetMeta(spreadsheet_id);
  if (meta.sheets.includes(tab_name)) return;

  const client = getSheetsClient();
  await client.spreadsheets.batchUpdate({
    spreadsheetId: spreadsheet_id,
    requestBody: {
      requests: [{ addSheet: { properties: { title: tab_name } } }],
    },
  });
}

/**
 * Overwrite a sheet tab: clear all existing data, then write header row + data rows.
 *
 * @param {string} spreadsheet_id
 * @param {string} tab_name
 * @param {Record<string, any>[]} rows — Array of row objects
 * @param {string[]} headers — Column headers in order
 * @returns {Promise<{ written_rows: number }>}
 */
export async function overwriteSheet(spreadsheet_id, tab_name, rows, headers) {
  const client = getSheetsClient();

  // Clear the entire tab
  await client.spreadsheets.values.clear({
    spreadsheetId: spreadsheet_id,
    range: tab_name,
  });

  // Build 2D array: header row + data rows
  const values = [
    headers,
    ...rows.map((row) =>
      headers.map((h) => row[h] ?? row[normaliseHeader(h)] ?? '')
    ),
  ];

  await client.spreadsheets.values.update({
    spreadsheetId: spreadsheet_id,
    range: `${tab_name}!A1`,
    valueInputOption: 'USER_ENTERED',
    requestBody: { values },
  });

  return { written_rows: rows.length };
}

/**
 * Clear all content from a sheet range.
 *
 * @param {string} spreadsheet_id
 * @param {string} range — Tab name or A1 range (e.g. 'Sheet1' or 'Sheet1!A1:Z')
 */
export async function clearSheet(spreadsheet_id, range) {
  const client = getSheetsClient();

  // Quote tab names with spaces
  if (range.includes(' ') && !range.startsWith("'") && !range.includes('!')) {
    range = `'${range}'`;
  }

  await client.spreadsheets.values.clear({
    spreadsheetId: spreadsheet_id,
    range,
  });
}

/**
 * Write a 2D array of values to a sheet range.
 *
 * @param {string} spreadsheet_id
 * @param {string} range — A1 range (e.g. 'Sheet1!A1')
 * @param {any[][]} values — 2D array of cell values
 */
export async function writeSheet(spreadsheet_id, range, values) {
  const client = getSheetsClient();
  await client.spreadsheets.values.update({
    spreadsheetId: spreadsheet_id,
    range,
    valueInputOption: 'RAW',
    requestBody: { values },
  });
}

/**
 * Write to multiple individual cells in a single batch request.
 *
 * @param {string} spreadsheet_id
 * @param {Array<{ range: string, value: any }>} updates — Array of { range, value } pairs
 */
export async function writeCells(spreadsheet_id, updates) {
  const client = getSheetsClient();
  await client.spreadsheets.values.batchUpdate({
    spreadsheetId: spreadsheet_id,
    requestBody: {
      valueInputOption: 'RAW',
      data: updates.map((u) => ({
        range: u.range,
        values: [[u.value]],
      })),
    },
  });
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Normalise a header string to snake_case.
 * "Party Name" → "party_name", "Cost Centre (CC)" → "cost_centre_cc"
 *
 * @param {string} header
 * @returns {string}
 */
export function normaliseHeader(header) {
  return String(header || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
}

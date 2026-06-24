/**
 * Generic bidirectional sync engine for Google Sheets.
 *
 * Syncs an array of data rows to a Google Sheet tab, respecting column ownership:
 * - System columns: overwritten on every sync
 * - Human columns: never touched (preserved across syncs)
 *
 * Workers provide their own SHEET_DEFINITIONS and Sequelize queries.
 * This module handles only the sync algorithm.
 */

import { fetchSheetRows, appendRows, updateRow, batchUpdateRows, ensureSheets } from './gsheet.js';

/**
 * Sync an array of data rows to a Google Sheet tab.
 *
 * - New rows (key not in sheet): appended with blank human columns
 * - Changed rows (system column differs): system columns updated, human columns preserved
 * - Unchanged rows: skipped
 *
 * @param {string} spreadsheet_id
 * @param {string} tab_name
 * @param {Record<string, any>[]} rows — Pre-mapped data (plain objects, not Sequelize models)
 * @param {object} definition
 * @param {string} definition.key_column — Column used to match rows (e.g. 'file_hash')
 * @param {string[]} definition.system_columns — Columns written by system
 * @param {string[]} definition.human_columns — Columns reserved for human edits
 * @returns {Promise<{ appended: number, updated: number, unchanged: number }>}
 */
export async function syncRows(spreadsheet_id, tab_name, rows, definition) {
  const { key_column, system_columns, human_columns } = definition;
  const all_headers = [...system_columns, ...human_columns];

  const sheet_rows = await fetchSheetRows(spreadsheet_id, tab_name);
  const sheet_by_key = new Map(sheet_rows.map((r) => [String(r[key_column] ?? ''), r]));

  // Partition rows into appends, updates, and unchanged so we can issue
  // at most one appendRows + one batchUpdateRows call regardless of K.
  // Pre-batching this loop issued 1 write per changed row, blowing the
  // 60 writes/min/user quota on syncs with K > 60.
  const to_append = [];
  const to_update = [];
  let unchanged = 0;

  for (const row of rows) {
    const key_value = String(row[key_column] ?? '');
    const existing = sheet_by_key.get(key_value);

    if (!existing) {
      const new_row = { ...row };
      for (const h of human_columns) {
        if (!(h in new_row)) new_row[h] = '';
      }
      to_append.push(new_row);
    } else if (hasSystemChanges(existing, row, system_columns, key_column)) {
      to_update.push({ key_value, updates: row });
    } else {
      unchanged++;
    }
  }

  // Updates first, then appends — the append invalidates the tab's data
  // cache, so running updates beforehand lets them benefit from the warm
  // cache populated by fetchSheetRows above.
  if (to_update.length > 0) {
    await batchUpdateRows(spreadsheet_id, tab_name, key_column, to_update);
  }
  if (to_append.length > 0) {
    await appendRows(spreadsheet_id, tab_name, to_append, all_headers);
  }

  return { appended: to_append.length, updated: to_update.length, unchanged };
}

/**
 * Sync rows with read-back of human-edited columns.
 *
 * Same as syncRows but also reads back values from human columns in the sheet.
 * Returns the human edits so the caller can apply them to their own database.
 *
 * @param {string} spreadsheet_id
 * @param {string} tab_name
 * @param {Record<string, any>[]} rows
 * @param {object} definition — { key_column, system_columns, human_columns }
 * @param {object} read_back_config
 * @param {Array<{ sheet_col: string, db_col?: string, normalize?: (val: any) => any }>} read_back_config.columns
 * @returns {Promise<{ appended: number, updated: number, unchanged: number, read_back: Array<{ key_value: string, updates: Record<string, any> }> }>}
 */
export async function syncRowsWithReadBack(spreadsheet_id, tab_name, rows, definition, read_back_config) {
  const { key_column, system_columns, human_columns } = definition;
  const all_headers = [...system_columns, ...human_columns];

  const sheet_rows = await fetchSheetRows(spreadsheet_id, tab_name);
  const sheet_by_key = new Map(sheet_rows.map((r) => [String(r[key_column] ?? ''), r]));

  // Partition + collect read-backs from the pre-write sheet state.
  // Read-back MUST come from the snapshot taken before our writes fire;
  // fetchSheetRows above gives us exactly that snapshot.
  const to_append = [];
  const to_update = [];
  let unchanged = 0;
  const read_back = [];

  for (const row of rows) {
    const key_value = String(row[key_column] ?? '');
    const existing = sheet_by_key.get(key_value);

    if (!existing) {
      const new_row = { ...row };
      for (const h of human_columns) {
        if (!(h in new_row)) new_row[h] = '';
      }
      to_append.push(new_row);
      continue;
    }

    // Read back human columns from the pre-write snapshot.
    const updates = {};
    for (const col_def of read_back_config.columns) {
      const sheet_val = existing[col_def.sheet_col];
      if (sheet_val != null && String(sheet_val).trim()) {
        const target_col = col_def.db_col || col_def.sheet_col;
        const value = col_def.normalize
          ? col_def.normalize(sheet_val)
          : String(sheet_val).trim();
        updates[target_col] = value;
      }
    }
    if (Object.keys(updates).length > 0) {
      read_back.push({ key_value, updates });
    }

    if (hasSystemChanges(existing, row, system_columns, key_column)) {
      to_update.push({ key_value, updates: row });
    } else {
      unchanged++;
    }
  }

  if (to_update.length > 0) {
    await batchUpdateRows(spreadsheet_id, tab_name, key_column, to_update);
  }
  if (to_append.length > 0) {
    await appendRows(spreadsheet_id, tab_name, to_append, all_headers);
  }

  return {
    appended: to_append.length,
    updated: to_update.length,
    unchanged,
    read_back,
  };
}

/**
 * Ensure sheet tabs exist with combined system + human column headers.
 *
 * @param {string} spreadsheet_id
 * @param {Record<string, { system_columns: string[], human_columns: string[] }>} definitions
 * @returns {Promise<{ created: string[], skipped: string[] }>}
 */
export async function ensureSyncSheets(spreadsheet_id, definitions) {
  const flat_definitions = {};
  for (const [tab, config] of Object.entries(definitions)) {
    flat_definitions[tab] = [...config.system_columns, ...config.human_columns];
  }
  return ensureSheets(spreadsheet_id, flat_definitions);
}

/**
 * Check if any system column value has changed between sheet row and new data.
 *
 * @param {Record<string, any>} sheet_row — Existing row from Google Sheets
 * @param {Record<string, any>} new_data — New data to compare
 * @param {string[]} system_columns — List of system column names
 * @param {string} key_column — Key column to skip in comparison
 * @returns {boolean}
 */
export function hasSystemChanges(sheet_row, new_data, system_columns, key_column) {
  for (const col of system_columns) {
    if (col === key_column) continue;
    const sheet_val = String(sheet_row[col] ?? '');
    const new_val = String(new_data[col] ?? '');
    if (sheet_val !== new_val) return true;
  }
  return false;
}

/**
 * Format a date for display in Google Sheets.
 *
 * @param {Date|string|null} date
 * @returns {string} — "YYYY-MM-DD HH:mm:ss" or empty string
 */
export function formatDateForSheet(date) {
  if (!date) return '';
  const d = new Date(date);
  return isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 19).replace('T', ' ');
}

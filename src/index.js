/**
 * @fob/lib-worker-google
 *
 * Google Workspace API client for process engine workers (Sheets + Drive).
 */

// Auth
export { getSheetsClient, getDriveClient, resetClients } from './auth.js';

// Google Sheets
export {
  fetchSheet,
  fetchSheetRows,
  fetchSheetMeta,
  appendRows,
  updateRow,
  batchUpdateRows,
  findRow,
  ensureSheets,
  ensureTab,
  overwriteSheet,
  clearSheet,
  writeSheet,
  writeCells,
  normaliseHeader,
} from './gsheet.js';

// Google Drive
export {
  listFiles,
  listAllFiles,
  downloadFile,
  getFileMeta,
  uploadFile,
  upsertFile,
} from './gdrive.js';

// Sheets Sync Engine
export {
  syncRows,
  syncRowsWithReadBack,
  ensureSyncSheets,
  hasSystemChanges,
  formatDateForSheet,
} from './sheets-sync.js';

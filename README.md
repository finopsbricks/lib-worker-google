# @fob/lib-worker-google

Google Sheets + Drive API wrappers for FinOpsBricks workers, plus a bidirectional sheets sync engine that respects system/human column ownership.

## Install

```bash
npm install @fob/lib-worker-google@file:../../lib/lib-worker-google
```

## Env Vars

| Variable | Required | Purpose |
|---|---|---|
| `GOOGLE_SERVICE_ACCOUNT_KEY` | Yes | Base64-encoded Google service account JSON |

## Exports

### Auth

| Function | Description |
|---|---|
| `getSheetsClient()` | Singleton Google Sheets API v4 client |
| `getDriveClient()` | Singleton Google Drive API v3 client |
| `resetClients()` | Reset cached clients (testing) |

### Google Sheets

| Function | Description |
|---|---|
| `fetchSheetRows(spreadsheet_id, tab_name)` | Fetch tab as array of objects (headers normalized to snake_case) |
| `fetchSheet(spreadsheet_id, range)` | Fetch range as raw 2D array |
| `fetchSheetMeta(spreadsheet_id)` | Spreadsheet title + tab names |
| `appendRows(spreadsheet_id, tab_name, rows, headers)` | Append rows (as objects) |
| `updateRow(spreadsheet_id, tab_name, key_column, key_value, updates)` | Find + update a row |
| `findRow(spreadsheet_id, tab_name, key_column, key_value)` | Find a single row by key |
| `ensureSheets(spreadsheet_id, sheet_definitions)` | Create tabs + headers if missing |
| `ensureTab(spreadsheet_id, tab_name, headers)` | Create a single tab if missing |
| `overwriteSheet(spreadsheet_id, tab_name, rows, headers)` | Clear, then rewrite a tab |
| `clearSheet(spreadsheet_id, range)` | Clear all content from a range |
| `writeSheet(spreadsheet_id, range, values)` | Write raw 2D array to a range |
| `writeCells(spreadsheet_id, updates)` | Batch-write individual cells |
| `normaliseHeader(header)` | Normalize a header string to snake_case |

### Google Drive

| Function | Description |
|---|---|
| `listFiles(folder_id, opts?)` | List files in a folder (one page) |
| `listAllFiles(folder_id, opts?)` | List ALL files, auto-paginating |
| `downloadFile(file_id)` | Download file as `Buffer` |
| `getFileMeta(file_id)` | File metadata |
| `uploadFile(folder_id, name, buffer, mime_type)` | Upload a new file |
| `upsertFile(folder_id, name, buffer, mime_type)` | Upload, replacing an existing file with the same name |

### Sheets Sync Engine

Bidirectional sync that distinguishes system-owned columns from human-edited ones:

| Function | Description |
|---|---|
| `syncRows(spreadsheet_id, tab_name, rows, definition)` | Sync data rows to a sheet |
| `syncRowsWithReadBack(spreadsheet_id, tab_name, rows, definition, read_back_config)` | Sync + return human-edited column values |
| `ensureSyncSheets(spreadsheet_id, definitions)` | Ensure sync tabs exist |
| `hasSystemChanges(row, definition)` | Detect whether system-owned columns changed |
| `formatDateForSheet(value)` | Format a date for Sheets cell display |

## See Also

- FDE Handbook → `step-patterns/capabilities/google-sheets-integration.md` for usage patterns

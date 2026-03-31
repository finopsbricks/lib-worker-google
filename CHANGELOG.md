# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.1.0] - 2026-03-31

### Added
- `auth.js` — Shared GoogleAuth with lazy singleton (Sheets + Drive scope union)
- `gsheet.js` — Google Sheets API client: fetchSheet, fetchSheetRows, fetchSheetMeta, appendRows, updateRow, findRow, ensureSheets, ensureTab, overwriteSheet, clearSheet, writeSheet, writeCells, normaliseHeader
- `gdrive.js` — Google Drive API client: listFiles, listAllFiles, downloadFile, getFileMeta, uploadFile, upsertFile
- `sheets-sync.js` — Generic bidirectional sync engine: syncRows, syncRowsWithReadBack, ensureSyncSheets, hasSystemChanges, formatDateForSheet
- Full test suite for all modules

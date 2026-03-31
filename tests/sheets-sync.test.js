import { jest } from '@jest/globals';

// Mock the gsheet module
const mockFetchSheetRows = jest.fn();
const mockAppendRows = jest.fn();
const mockUpdateRow = jest.fn();
const mockEnsureSheets = jest.fn();

jest.unstable_mockModule('../src/gsheet.js', () => ({
  fetchSheetRows: mockFetchSheetRows,
  appendRows: mockAppendRows,
  updateRow: mockUpdateRow,
  ensureSheets: mockEnsureSheets,
}));

let syncRows, syncRowsWithReadBack, ensureSyncSheets, hasSystemChanges, formatDateForSheet;

beforeAll(async () => {
  const mod = await import('../src/sheets-sync.js');
  syncRows = mod.syncRows;
  syncRowsWithReadBack = mod.syncRowsWithReadBack;
  ensureSyncSheets = mod.ensureSyncSheets;
  hasSystemChanges = mod.hasSystemChanges;
  formatDateForSheet = mod.formatDateForSheet;
});

beforeEach(() => {
  jest.clearAllMocks();
  mockAppendRows.mockResolvedValue({ updated_rows: 1 });
  mockUpdateRow.mockResolvedValue({ found: true, row_number: 2 });
});

const DEFINITION = {
  key_column: 'file_hash',
  system_columns: ['file_hash', 'file_name', 'status', 'updated_at'],
  human_columns: ['review_status', 'notes'],
};

// ---------------------------------------------------------------------------
// hasSystemChanges
// ---------------------------------------------------------------------------

describe('hasSystemChanges', () => {
  test('detects changes in system columns', () => {
    const sheet_row = { file_hash: 'abc', file_name: 'old.pdf', status: 'pending' };
    const new_data = { file_hash: 'abc', file_name: 'new.pdf', status: 'pending' };
    expect(hasSystemChanges(sheet_row, new_data, ['file_hash', 'file_name', 'status'], 'file_hash')).toBe(true);
  });

  test('returns false when no changes', () => {
    const row = { file_hash: 'abc', file_name: 'doc.pdf', status: 'done' };
    expect(hasSystemChanges(row, row, ['file_hash', 'file_name', 'status'], 'file_hash')).toBe(false);
  });

  test('skips key column in comparison', () => {
    const sheet_row = { file_hash: 'abc', file_name: 'doc.pdf' };
    const new_data = { file_hash: 'abc', file_name: 'doc.pdf' };
    expect(hasSystemChanges(sheet_row, new_data, ['file_hash', 'file_name'], 'file_hash')).toBe(false);
  });

  test('treats null/undefined as empty string', () => {
    const sheet_row = { file_hash: 'abc', file_name: null };
    const new_data = { file_hash: 'abc', file_name: '' };
    expect(hasSystemChanges(sheet_row, new_data, ['file_hash', 'file_name'], 'file_hash')).toBe(false);
  });

  test('treats undefined as empty string', () => {
    const sheet_row = { file_hash: 'abc' };
    const new_data = { file_hash: 'abc', file_name: '' };
    expect(hasSystemChanges(sheet_row, new_data, ['file_hash', 'file_name'], 'file_hash')).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// formatDateForSheet
// ---------------------------------------------------------------------------

describe('formatDateForSheet', () => {
  test('formats a Date object', () => {
    const result = formatDateForSheet(new Date('2026-03-15T10:30:45Z'));
    expect(result).toBe('2026-03-15 10:30:45');
  });

  test('formats a date string', () => {
    const result = formatDateForSheet('2026-01-01T00:00:00Z');
    expect(result).toBe('2026-01-01 00:00:00');
  });

  test('returns empty string for null', () => {
    expect(formatDateForSheet(null)).toBe('');
  });

  test('returns empty string for invalid date', () => {
    expect(formatDateForSheet('not-a-date')).toBe('');
  });
});

// ---------------------------------------------------------------------------
// syncRows
// ---------------------------------------------------------------------------

describe('syncRows', () => {
  test('appends new rows not in sheet', async () => {
    mockFetchSheetRows.mockResolvedValue([]);

    const result = await syncRows('sheet-id', 'docs', [
      { file_hash: 'abc', file_name: 'doc.pdf', status: 'new', updated_at: '' },
    ], DEFINITION);

    expect(result).toEqual({ appended: 1, updated: 0, unchanged: 0 });
    expect(mockAppendRows).toHaveBeenCalledTimes(1);

    // Verify human columns are blank on new rows
    const appended_row = mockAppendRows.mock.calls[0][2][0];
    expect(appended_row.review_status).toBe('');
    expect(appended_row.notes).toBe('');
  });

  test('updates rows with changed system columns', async () => {
    mockFetchSheetRows.mockResolvedValue([
      { file_hash: 'abc', file_name: 'old.pdf', status: 'pending', updated_at: '', review_status: 'approved', notes: 'good' },
    ]);

    const result = await syncRows('sheet-id', 'docs', [
      { file_hash: 'abc', file_name: 'new.pdf', status: 'pending', updated_at: '' },
    ], DEFINITION);

    expect(result).toEqual({ appended: 0, updated: 1, unchanged: 0 });
    expect(mockUpdateRow).toHaveBeenCalledTimes(1);
  });

  test('skips unchanged rows', async () => {
    mockFetchSheetRows.mockResolvedValue([
      { file_hash: 'abc', file_name: 'doc.pdf', status: 'done', updated_at: '' },
    ]);

    const result = await syncRows('sheet-id', 'docs', [
      { file_hash: 'abc', file_name: 'doc.pdf', status: 'done', updated_at: '' },
    ], DEFINITION);

    expect(result).toEqual({ appended: 0, updated: 0, unchanged: 1 });
    expect(mockAppendRows).not.toHaveBeenCalled();
    expect(mockUpdateRow).not.toHaveBeenCalled();
  });

  test('handles empty data array', async () => {
    mockFetchSheetRows.mockResolvedValue([{ file_hash: 'abc' }]);

    const result = await syncRows('sheet-id', 'docs', [], DEFINITION);
    expect(result).toEqual({ appended: 0, updated: 0, unchanged: 0 });
    expect(mockAppendRows).not.toHaveBeenCalled();
  });

  test('handles mixed append + update + unchanged', async () => {
    mockFetchSheetRows.mockResolvedValue([
      { file_hash: 'a', file_name: 'old.pdf', status: 'done', updated_at: '' },
      { file_hash: 'b', file_name: 'same.pdf', status: 'done', updated_at: '' },
    ]);

    const result = await syncRows('sheet-id', 'docs', [
      { file_hash: 'a', file_name: 'new.pdf', status: 'done', updated_at: '' }, // updated
      { file_hash: 'b', file_name: 'same.pdf', status: 'done', updated_at: '' }, // unchanged
      { file_hash: 'c', file_name: 'brand-new.pdf', status: 'new', updated_at: '' }, // appended
    ], DEFINITION);

    expect(result).toEqual({ appended: 1, updated: 1, unchanged: 1 });
  });
});

// ---------------------------------------------------------------------------
// syncRowsWithReadBack
// ---------------------------------------------------------------------------

describe('syncRowsWithReadBack', () => {
  test('returns read_back for rows with human edits', async () => {
    mockFetchSheetRows.mockResolvedValue([
      { file_hash: 'abc', file_name: 'doc.pdf', status: 'done', updated_at: '',
        review_status: 'approved', notes: 'looks good' },
    ]);

    const result = await syncRowsWithReadBack(
      'sheet-id', 'docs',
      [{ file_hash: 'abc', file_name: 'doc.pdf', status: 'done', updated_at: '' }],
      DEFINITION,
      { columns: [{ sheet_col: 'review_status' }, { sheet_col: 'notes' }] }
    );

    expect(result.read_back).toHaveLength(1);
    expect(result.read_back[0].key_value).toBe('abc');
    expect(result.read_back[0].updates).toEqual({
      review_status: 'approved',
      notes: 'looks good',
    });
  });

  test('maps sheet_col to db_col when specified', async () => {
    mockFetchSheetRows.mockResolvedValue([
      { file_hash: 'abc', file_name: 'doc.pdf', status: 'done', updated_at: '',
        corrected_name: 'Fixed Name' },
    ]);

    const result = await syncRowsWithReadBack(
      'sheet-id', 'docs',
      [{ file_hash: 'abc', file_name: 'doc.pdf', status: 'done', updated_at: '' }],
      DEFINITION,
      { columns: [{ sheet_col: 'corrected_name', db_col: 'canonical_name' }] }
    );

    expect(result.read_back[0].updates).toEqual({ canonical_name: 'Fixed Name' });
  });

  test('applies normalize function', async () => {
    mockFetchSheetRows.mockResolvedValue([
      { file_hash: 'abc', file_name: 'doc.pdf', status: 'done', updated_at: '',
        is_active: 'yes' },
    ]);

    const normalize_bool = (val) => {
      const v = String(val).trim().toLowerCase();
      return v === 'yes' || v === 'true' || v === '1' ? 1 : 0;
    };

    const result = await syncRowsWithReadBack(
      'sheet-id', 'docs',
      [{ file_hash: 'abc', file_name: 'doc.pdf', status: 'done', updated_at: '' }],
      DEFINITION,
      { columns: [{ sheet_col: 'is_active', normalize: normalize_bool }] }
    );

    expect(result.read_back[0].updates).toEqual({ is_active: 1 });
  });

  test('returns empty read_back when no human columns edited', async () => {
    mockFetchSheetRows.mockResolvedValue([
      { file_hash: 'abc', file_name: 'doc.pdf', status: 'done', updated_at: '',
        review_status: '', notes: '' },
    ]);

    const result = await syncRowsWithReadBack(
      'sheet-id', 'docs',
      [{ file_hash: 'abc', file_name: 'doc.pdf', status: 'done', updated_at: '' }],
      DEFINITION,
      { columns: [{ sheet_col: 'review_status' }, { sheet_col: 'notes' }] }
    );

    expect(result.read_back).toHaveLength(0);
  });

  test('still appends new rows', async () => {
    mockFetchSheetRows.mockResolvedValue([]);

    const result = await syncRowsWithReadBack(
      'sheet-id', 'docs',
      [{ file_hash: 'new', file_name: 'new.pdf', status: 'new', updated_at: '' }],
      DEFINITION,
      { columns: [{ sheet_col: 'review_status' }] }
    );

    expect(result.appended).toBe(1);
    expect(result.read_back).toHaveLength(0);
    expect(mockAppendRows).toHaveBeenCalledTimes(1);
  });
});

// ---------------------------------------------------------------------------
// ensureSyncSheets
// ---------------------------------------------------------------------------

describe('ensureSyncSheets', () => {
  test('builds combined headers and delegates to ensureSheets', async () => {
    mockEnsureSheets.mockResolvedValue({ created: ['docs'], skipped: [] });

    const result = await ensureSyncSheets('sheet-id', {
      docs: {
        system_columns: ['file_hash', 'file_name'],
        human_columns: ['notes'],
      },
    });

    expect(result).toEqual({ created: ['docs'], skipped: [] });
    expect(mockEnsureSheets).toHaveBeenCalledWith('sheet-id', {
      docs: ['file_hash', 'file_name', 'notes'],
    });
  });
});

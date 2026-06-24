import { jest } from '@jest/globals';

// Mock auth module
const mockSheetsClient = {
  spreadsheets: {
    values: {
      get: jest.fn(),
      append: jest.fn(),
      update: jest.fn(),
      clear: jest.fn(),
      batchUpdate: jest.fn(),
    },
    get: jest.fn(),
    batchUpdate: jest.fn(),
  },
};

jest.unstable_mockModule('../src/auth.js', () => ({
  getSheetsClient: () => mockSheetsClient,
}));

let gsheet;

beforeAll(async () => {
  gsheet = await import('../src/gsheet.js');
});

beforeEach(() => {
  jest.clearAllMocks();
  // fetchSheet memoizes by (spreadsheet_id, range) for FETCH_CACHE_TTL_MS;
  // clear between tests so sequential tests with the same args don't reuse
  // a prior test's mocked promise.
  gsheet._clearFetchCache();
});

describe('normaliseHeader', () => {
  test('converts to snake_case', () => {
    expect(gsheet.normaliseHeader('Party Name')).toBe('party_name');
  });

  test('handles parentheses', () => {
    expect(gsheet.normaliseHeader('Cost Centre (CC)')).toBe('cost_centre_cc');
  });

  test('trims whitespace', () => {
    expect(gsheet.normaliseHeader('  Amount  ')).toBe('amount');
  });

  test('handles empty/null', () => {
    expect(gsheet.normaliseHeader('')).toBe('');
    expect(gsheet.normaliseHeader(null)).toBe('');
  });
});

describe('fetchSheet', () => {
  test('returns 2D array from API', async () => {
    mockSheetsClient.spreadsheets.values.get.mockResolvedValue({
      data: { values: [['A', 'B'], ['1', '2']] },
    });

    const result = await gsheet.fetchSheet('sheet-id', 'Tab1');
    expect(result).toEqual([['A', 'B'], ['1', '2']]);
  });

  test('returns empty array when no values', async () => {
    mockSheetsClient.spreadsheets.values.get.mockResolvedValue({ data: {} });
    const result = await gsheet.fetchSheet('sheet-id', 'Tab1');
    expect(result).toEqual([]);
  });

  test('quotes tab names with spaces', async () => {
    mockSheetsClient.spreadsheets.values.get.mockResolvedValue({ data: { values: [] } });
    await gsheet.fetchSheet('sheet-id', 'My Tab');

    expect(mockSheetsClient.spreadsheets.values.get).toHaveBeenCalledWith(
      expect.objectContaining({ range: "'My Tab'" })
    );
  });

  test('does not quote tab names with ! (already A1 notation)', async () => {
    mockSheetsClient.spreadsheets.values.get.mockResolvedValue({ data: { values: [] } });
    await gsheet.fetchSheet('sheet-id', 'My Tab!A1:Z');

    expect(mockSheetsClient.spreadsheets.values.get).toHaveBeenCalledWith(
      expect.objectContaining({ range: 'My Tab!A1:Z' })
    );
  });
});

describe('fetchSheetRows', () => {
  test('converts header + data rows to objects', async () => {
    mockSheetsClient.spreadsheets.values.get.mockResolvedValue({
      data: { values: [['Name', 'Amount'], ['Alice', 100], ['Bob', 200]] },
    });

    const result = await gsheet.fetchSheetRows('sheet-id', 'Tab1');
    expect(result).toEqual([
      { name: 'Alice', amount: 100 },
      { name: 'Bob', amount: 200 },
    ]);
  });

  test('returns empty array when less than 2 rows', async () => {
    mockSheetsClient.spreadsheets.values.get.mockResolvedValue({
      data: { values: [['Name', 'Amount']] },
    });
    const result = await gsheet.fetchSheetRows('sheet-id', 'Tab1');
    expect(result).toEqual([]);
  });

  test('skips empty rows', async () => {
    mockSheetsClient.spreadsheets.values.get.mockResolvedValue({
      data: { values: [['Name'], ['Alice'], ['', null], ['Bob']] },
    });

    const result = await gsheet.fetchSheetRows('sheet-id', 'Tab1');
    expect(result).toHaveLength(2);
  });

  test('fills missing cells with null', async () => {
    mockSheetsClient.spreadsheets.values.get.mockResolvedValue({
      data: { values: [['A', 'B', 'C'], ['1']] },
    });

    const result = await gsheet.fetchSheetRows('sheet-id', 'Tab1');
    expect(result[0]).toEqual({ a: '1', b: null, c: null });
  });
});

describe('fetchSheetMeta', () => {
  test('returns title, sheet names, and details', async () => {
    mockSheetsClient.spreadsheets.get.mockResolvedValue({
      data: {
        properties: { title: 'My Spreadsheet' },
        sheets: [
          { properties: { title: 'Sheet1', sheetId: 0, gridProperties: { columnCount: 26 } } },
          { properties: { title: 'Sheet2', sheetId: 1, gridProperties: { columnCount: 10 } } },
        ],
      },
    });

    const result = await gsheet.fetchSheetMeta('sheet-id');
    expect(result.title).toBe('My Spreadsheet');
    expect(result.sheets).toEqual(['Sheet1', 'Sheet2']);
    expect(result.sheet_details).toEqual([
      { title: 'Sheet1', sheetId: 0, columnCount: 26 },
      { title: 'Sheet2', sheetId: 1, columnCount: 10 },
    ]);
  });
});

describe('appendRows', () => {
  test('reads headers and maps row objects to arrays', async () => {
    mockSheetsClient.spreadsheets.values.get.mockResolvedValue({
      data: { values: [['Name', 'Amount']] },
    });
    mockSheetsClient.spreadsheets.values.append.mockResolvedValue({
      data: { updates: { updatedRows: 1 } },
    });

    const result = await gsheet.appendRows('sheet-id', 'Tab1', [{ name: 'Alice', amount: 100 }]);
    expect(result).toEqual({ updated_rows: 1 });

    const call = mockSheetsClient.spreadsheets.values.append.mock.calls[0][0];
    expect(call.requestBody.values).toEqual([['Alice', 100]]);
  });

  test('returns zero for empty rows array', async () => {
    const result = await gsheet.appendRows('sheet-id', 'Tab1', []);
    expect(result).toEqual({ updated_rows: 0 });
  });

  test('uses fallback headers when sheet has no header row', async () => {
    mockSheetsClient.spreadsheets.values.get.mockResolvedValue({ data: { values: [] } });
    mockSheetsClient.spreadsheets.values.append.mockResolvedValue({
      data: { updates: { updatedRows: 1 } },
    });

    await gsheet.appendRows('sheet-id', 'Tab1', [{ a: 1 }], ['a', 'b']);
    const call = mockSheetsClient.spreadsheets.values.append.mock.calls[0][0];
    expect(call.requestBody.values).toEqual([[1, '']]);
  });
});

describe('updateRow', () => {
  test('finds and updates row by key', async () => {
    mockSheetsClient.spreadsheets.values.get.mockResolvedValue({
      data: { values: [['id', 'name'], ['1', 'Alice'], ['2', 'Bob']] },
    });
    mockSheetsClient.spreadsheets.values.update.mockResolvedValue({});

    const result = await gsheet.updateRow('sheet-id', 'Tab1', 'id', '2', { name: 'Robert' });
    expect(result).toEqual({ found: true, row_number: 3 });

    const call = mockSheetsClient.spreadsheets.values.update.mock.calls[0][0];
    expect(call.range).toBe('Tab1!A3');
    expect(call.requestBody.values[0]).toEqual(['2', 'Robert']);
  });

  test('returns not found when key missing', async () => {
    mockSheetsClient.spreadsheets.values.get.mockResolvedValue({
      data: { values: [['id', 'name'], ['1', 'Alice']] },
    });

    const result = await gsheet.updateRow('sheet-id', 'Tab1', 'id', '99', { name: 'Nobody' });
    expect(result).toEqual({ found: false, row_number: null });
  });

  test('returns not found when less than 2 rows', async () => {
    mockSheetsClient.spreadsheets.values.get.mockResolvedValue({
      data: { values: [['id']] },
    });
    const result = await gsheet.updateRow('sheet-id', 'Tab1', 'id', '1', {});
    expect(result).toEqual({ found: false, row_number: null });
  });
});

describe('findRow', () => {
  test('finds row and returns as object', async () => {
    mockSheetsClient.spreadsheets.values.get.mockResolvedValue({
      data: { values: [['id', 'name'], ['1', 'Alice'], ['2', 'Bob']] },
    });

    const result = await gsheet.findRow('sheet-id', 'Tab1', 'id', '2');
    expect(result).toEqual({ id: '2', name: 'Bob' });
  });

  test('returns null when not found', async () => {
    mockSheetsClient.spreadsheets.values.get.mockResolvedValue({
      data: { values: [['id', 'name'], ['1', 'Alice']] },
    });
    const result = await gsheet.findRow('sheet-id', 'Tab1', 'id', '99');
    expect(result).toBeNull();
  });
});

describe('ensureSheets', () => {
  test('creates missing tabs with headers', async () => {
    mockSheetsClient.spreadsheets.get.mockResolvedValue({
      data: {
        properties: { title: 'Test' },
        sheets: [],
      },
    });
    mockSheetsClient.spreadsheets.batchUpdate.mockResolvedValue({});
    mockSheetsClient.spreadsheets.values.update.mockResolvedValue({});

    const result = await gsheet.ensureSheets('sheet-id', { tab1: ['col_a', 'col_b'] });
    expect(result.created).toEqual(['tab1']);
    expect(mockSheetsClient.spreadsheets.batchUpdate).toHaveBeenCalled();
    expect(mockSheetsClient.spreadsheets.values.update).toHaveBeenCalled();
  });

  test('skips existing tabs', async () => {
    mockSheetsClient.spreadsheets.get.mockResolvedValue({
      data: {
        properties: { title: 'Test' },
        sheets: [{ properties: { title: 'tab1', sheetId: 0, gridProperties: { columnCount: 26 } } }],
      },
    });
    mockSheetsClient.spreadsheets.values.get.mockResolvedValue({
      data: { values: [['col_a', 'col_b']] },
    });

    const result = await gsheet.ensureSheets('sheet-id', { tab1: ['col_a', 'col_b'] });
    expect(result.skipped).toEqual(['tab1']);
    expect(result.created).toEqual([]);
  });
});

describe('ensureTab', () => {
  test('creates tab if missing', async () => {
    mockSheetsClient.spreadsheets.get.mockResolvedValue({
      data: { properties: { title: 'Test' }, sheets: [] },
    });
    mockSheetsClient.spreadsheets.batchUpdate.mockResolvedValue({});

    await gsheet.ensureTab('sheet-id', 'NewTab');
    expect(mockSheetsClient.spreadsheets.batchUpdate).toHaveBeenCalled();
  });

  test('skips if tab already exists', async () => {
    mockSheetsClient.spreadsheets.get.mockResolvedValue({
      data: {
        properties: { title: 'Test' },
        sheets: [{ properties: { title: 'ExistingTab', sheetId: 0, gridProperties: { columnCount: 26 } } }],
      },
    });

    await gsheet.ensureTab('sheet-id', 'ExistingTab');
    expect(mockSheetsClient.spreadsheets.batchUpdate).not.toHaveBeenCalled();
  });
});

describe('overwriteSheet', () => {
  test('clears then writes header + data', async () => {
    mockSheetsClient.spreadsheets.values.clear.mockResolvedValue({});
    mockSheetsClient.spreadsheets.values.update.mockResolvedValue({});

    const result = await gsheet.overwriteSheet('sheet-id', 'Tab1', [{ a: 1, b: 2 }], ['a', 'b']);
    expect(result).toEqual({ written_rows: 1 });
    expect(mockSheetsClient.spreadsheets.values.clear).toHaveBeenCalled();

    const update_call = mockSheetsClient.spreadsheets.values.update.mock.calls[0][0];
    expect(update_call.requestBody.values).toEqual([['a', 'b'], [1, 2]]);
  });
});

describe('clearSheet', () => {
  test('clears a range', async () => {
    mockSheetsClient.spreadsheets.values.clear.mockResolvedValue({});
    await gsheet.clearSheet('sheet-id', 'Tab1');
    expect(mockSheetsClient.spreadsheets.values.clear).toHaveBeenCalledWith(
      expect.objectContaining({ range: 'Tab1' })
    );
  });

  test('quotes tab names with spaces', async () => {
    mockSheetsClient.spreadsheets.values.clear.mockResolvedValue({});
    await gsheet.clearSheet('sheet-id', 'My Tab');
    expect(mockSheetsClient.spreadsheets.values.clear).toHaveBeenCalledWith(
      expect.objectContaining({ range: "'My Tab'" })
    );
  });
});

describe('writeSheet', () => {
  test('writes 2D array to range', async () => {
    mockSheetsClient.spreadsheets.values.update.mockResolvedValue({});
    await gsheet.writeSheet('sheet-id', 'Tab1!A1', [['a', 'b'], [1, 2]]);

    const call = mockSheetsClient.spreadsheets.values.update.mock.calls[0][0];
    expect(call.range).toBe('Tab1!A1');
    expect(call.valueInputOption).toBe('RAW');
    expect(call.requestBody.values).toEqual([['a', 'b'], [1, 2]]);
  });
});

describe('writeCells', () => {
  test('batch updates individual cells', async () => {
    mockSheetsClient.spreadsheets.values.batchUpdate.mockResolvedValue({});
    await gsheet.writeCells('sheet-id', [
      { range: 'Tab1!A1', value: 100 },
      { range: 'Tab1!B2', value: 'hello' },
    ]);

    const call = mockSheetsClient.spreadsheets.values.batchUpdate.mock.calls[0][0];
    expect(call.requestBody.data).toEqual([
      { range: 'Tab1!A1', values: [[100]] },
      { range: 'Tab1!B2', values: [['hello']] },
    ]);
  });
});

import { jest } from '@jest/globals';

// Mock the Google API modules before importing auth
const mockSheetsApi = jest.fn();
const mockDriveApi = jest.fn();
const MockGoogleAuth = jest.fn();

jest.unstable_mockModule('@googleapis/sheets', () => ({
  sheets: mockSheetsApi,
}));

jest.unstable_mockModule('@googleapis/drive', () => ({
  drive: mockDriveApi,
}));

jest.unstable_mockModule('google-auth-library', () => ({
  GoogleAuth: MockGoogleAuth,
}));

const FAKE_KEY = Buffer.from(JSON.stringify({
  type: 'service_account',
  project_id: 'test-project',
  private_key_id: 'key-id',
  private_key: 'fake-key',
  client_email: 'test@test.iam.gserviceaccount.com',
})).toString('base64');

let getSheetsClient, getDriveClient, resetClients;

beforeAll(async () => {
  const mod = await import('../src/auth.js');
  getSheetsClient = mod.getSheetsClient;
  getDriveClient = mod.getDriveClient;
  resetClients = mod.resetClients;
});

beforeEach(() => {
  // Clear call counts and reset return values
  mockSheetsApi.mockClear();
  mockDriveApi.mockClear();
  MockGoogleAuth.mockClear();

  mockSheetsApi.mockReturnValue({ spreadsheets: {} });
  mockDriveApi.mockReturnValue({ files: {} });
  MockGoogleAuth.mockImplementation(() => ({}));

  // Clear singleton cache
  resetClients();
  delete process.env.GOOGLE_SERVICE_ACCOUNT_KEY;
});

describe('auth', () => {
  test('throws when GOOGLE_SERVICE_ACCOUNT_KEY is missing', () => {
    delete process.env.GOOGLE_SERVICE_ACCOUNT_KEY;
    expect(() => getSheetsClient()).toThrow('GOOGLE_SERVICE_ACCOUNT_KEY is not configured');
  });

  test('decodes base64 key and creates GoogleAuth', () => {
    process.env.GOOGLE_SERVICE_ACCOUNT_KEY = FAKE_KEY;
    getSheetsClient();

    expect(MockGoogleAuth).toHaveBeenCalledTimes(1);
    const call = MockGoogleAuth.mock.calls[0][0];
    expect(call.credentials.project_id).toBe('test-project');
    expect(call.credentials.client_email).toBe('test@test.iam.gserviceaccount.com');
  });

  test('requests both Sheets and Drive scopes', () => {
    process.env.GOOGLE_SERVICE_ACCOUNT_KEY = FAKE_KEY;
    getSheetsClient();

    const scopes = MockGoogleAuth.mock.calls[0][0].scopes;
    expect(scopes).toContain('https://www.googleapis.com/auth/spreadsheets');
    expect(scopes).toContain('https://www.googleapis.com/auth/drive');
  });

  test('getSheetsClient returns sheets API client', () => {
    process.env.GOOGLE_SERVICE_ACCOUNT_KEY = FAKE_KEY;
    const sheets_stub = { spreadsheets: { values: {} } };
    mockSheetsApi.mockReturnValue(sheets_stub);

    const client = getSheetsClient();
    expect(client).toBe(sheets_stub);
    expect(mockSheetsApi).toHaveBeenCalledWith({ version: 'v4', auth: expect.anything() });
  });

  test('getDriveClient returns drive API client', () => {
    process.env.GOOGLE_SERVICE_ACCOUNT_KEY = FAKE_KEY;
    const drive_stub = { files: { list: jest.fn() } };
    mockDriveApi.mockReturnValue(drive_stub);

    const client = getDriveClient();
    expect(client).toBe(drive_stub);
    expect(mockDriveApi).toHaveBeenCalledWith({ version: 'v3', auth: expect.anything() });
  });

  test('caches clients on subsequent calls', () => {
    process.env.GOOGLE_SERVICE_ACCOUNT_KEY = FAKE_KEY;
    const client1 = getSheetsClient();
    const client2 = getSheetsClient();
    expect(client1).toBe(client2);
    expect(MockGoogleAuth).toHaveBeenCalledTimes(1);
    expect(mockSheetsApi).toHaveBeenCalledTimes(1);
  });

  test('shares auth between sheets and drive', () => {
    process.env.GOOGLE_SERVICE_ACCOUNT_KEY = FAKE_KEY;
    getSheetsClient();
    getDriveClient();
    expect(MockGoogleAuth).toHaveBeenCalledTimes(1);
  });

  test('resetClients clears cache', () => {
    process.env.GOOGLE_SERVICE_ACCOUNT_KEY = FAKE_KEY;
    getSheetsClient();
    resetClients();

    // After reset, new clients should be created
    getSheetsClient();
    expect(MockGoogleAuth).toHaveBeenCalledTimes(2);
    expect(mockSheetsApi).toHaveBeenCalledTimes(2);
  });
});

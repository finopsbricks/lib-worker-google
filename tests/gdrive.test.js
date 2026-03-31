import { jest } from '@jest/globals';

// Mock auth module
const mockDriveClient = {
  files: {
    list: jest.fn(),
    get: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
  },
};

jest.unstable_mockModule('../src/auth.js', () => ({
  getDriveClient: () => mockDriveClient,
}));

let gdrive;

beforeAll(async () => {
  gdrive = await import('../src/gdrive.js');
});

beforeEach(() => {
  jest.clearAllMocks();
});

describe('listFiles', () => {
  test('lists files in folder', async () => {
    const files = [{ id: '1', name: 'doc.pdf', mimeType: 'application/pdf' }];
    mockDriveClient.files.list.mockResolvedValue({
      data: { files, nextPageToken: null },
    });

    const result = await gdrive.listFiles('folder-123');
    expect(result.files).toEqual(files);
    expect(result.nextPageToken).toBeNull();

    const call = mockDriveClient.files.list.mock.calls[0][0];
    expect(call.q).toContain("'folder-123' in parents");
    expect(call.q).toContain('trashed = false');
  });

  test('applies mime_type filter', async () => {
    mockDriveClient.files.list.mockResolvedValue({ data: { files: [] } });
    await gdrive.listFiles('folder-123', { mime_type: 'application/pdf' });

    const call = mockDriveClient.files.list.mock.calls[0][0];
    expect(call.q).toContain("mimeType = 'application/pdf'");
  });

  test('passes page_size and page_token', async () => {
    mockDriveClient.files.list.mockResolvedValue({ data: { files: [] } });
    await gdrive.listFiles('folder-123', { page_size: 50, page_token: 'token-abc' });

    const call = mockDriveClient.files.list.mock.calls[0][0];
    expect(call.pageSize).toBe(50);
    expect(call.pageToken).toBe('token-abc');
  });
});

describe('listAllFiles', () => {
  test('auto-paginates across multiple pages', async () => {
    mockDriveClient.files.list
      .mockResolvedValueOnce({
        data: { files: [{ id: '1', name: 'a.pdf' }], nextPageToken: 'page2' },
      })
      .mockResolvedValueOnce({
        data: { files: [{ id: '2', name: 'b.pdf' }], nextPageToken: null },
      });

    const result = await gdrive.listAllFiles('folder-123');
    expect(result).toHaveLength(2);
    expect(result[0].name).toBe('a.pdf');
    expect(result[1].name).toBe('b.pdf');
    expect(mockDriveClient.files.list).toHaveBeenCalledTimes(2);
  });
});

describe('downloadFile', () => {
  test('returns Buffer from arraybuffer response', async () => {
    const content = new ArrayBuffer(4);
    new Uint8Array(content).set([0x50, 0x44, 0x46, 0x2d]); // "PDF-"
    mockDriveClient.files.get.mockResolvedValue({ data: content });

    const result = await gdrive.downloadFile('file-123');
    expect(Buffer.isBuffer(result)).toBe(true);
    expect(result.toString()).toBe('PDF-');
  });
});

describe('getFileMeta', () => {
  test('returns metadata fields', async () => {
    const meta = { id: 'file-123', name: 'doc.pdf', mimeType: 'application/pdf', size: '1024' };
    mockDriveClient.files.get.mockResolvedValue({ data: meta });

    const result = await gdrive.getFileMeta('file-123');
    expect(result).toEqual(meta);
    expect(mockDriveClient.files.get.mock.calls[0][0].fields).toContain('name');
  });
});

describe('uploadFile', () => {
  test('creates file with correct folder and mime type', async () => {
    mockDriveClient.files.create.mockResolvedValue({
      data: { id: 'new-id', name: 'report.pdf', webViewLink: 'https://...' },
    });

    const result = await gdrive.uploadFile('folder-123', 'report.pdf', Buffer.from('content'), 'application/pdf');
    expect(result.id).toBe('new-id');

    const call = mockDriveClient.files.create.mock.calls[0][0];
    expect(call.requestBody.parents).toEqual(['folder-123']);
    expect(call.requestBody.name).toBe('report.pdf');
    expect(call.media.mimeType).toBe('application/pdf');
  });
});

describe('upsertFile', () => {
  test('updates existing file when name matches', async () => {
    mockDriveClient.files.list.mockResolvedValue({
      data: { files: [{ id: 'existing-id' }] },
    });
    mockDriveClient.files.update.mockResolvedValue({
      data: { id: 'existing-id', name: 'report.pdf', webViewLink: 'https://...' },
    });

    const result = await gdrive.upsertFile('folder-123', 'report.pdf', Buffer.from('new content'), 'application/pdf');
    expect(result.replaced).toBe(true);
    expect(result.id).toBe('existing-id');
    expect(mockDriveClient.files.update).toHaveBeenCalled();
    expect(mockDriveClient.files.create).not.toHaveBeenCalled();
  });

  test('creates new file when no name match', async () => {
    mockDriveClient.files.list.mockResolvedValue({
      data: { files: [] },
    });
    mockDriveClient.files.create.mockResolvedValue({
      data: { id: 'new-id', name: 'report.pdf', webViewLink: 'https://...' },
    });

    const result = await gdrive.upsertFile('folder-123', 'report.pdf', Buffer.from('content'), 'application/pdf');
    expect(result.replaced).toBe(false);
    expect(result.id).toBe('new-id');
    expect(mockDriveClient.files.create).toHaveBeenCalled();
  });
});

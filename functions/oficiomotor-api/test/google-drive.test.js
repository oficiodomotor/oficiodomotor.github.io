import test from "node:test";
import assert from "node:assert/strict";
import {
  GoogleDriveClient,
  GoogleDriveError,
  getDriveClient,
} from "../src/google-drive.js";

const env = {
  GOOGLE_DRIVE_CLIENT_ID: "client-id",
  GOOGLE_DRIVE_CLIENT_SECRET: "client-secret",
  GOOGLE_DRIVE_REFRESH_TOKEN: "refresh-token",
};

function jsonResponse(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

function tokenFetch(extraFetch) {
  return async (url, options = {}) => {
    if (String(url) === "https://oauth2.googleapis.com/token") {
      return jsonResponse({ access_token: "access-token", expires_in: 3600 });
    }
    return extraFetch(url, options);
  };
}

test("refuses to run until all OAuth credentials are configured", async () => {
  const client = new GoogleDriveClient({ env: {} });
  assert.equal(client.isConfigured(), false);
  await assert.rejects(
    () => client.accessToken(),
    (error) => error instanceof GoogleDriveError &&
      error.code === "drive_not_configured" &&
      error.status === 503,
  );
  assert.throws(
    () => getDriveClient({ env: {} }),
    (error) => error.code === "drive_not_configured",
  );
});

test("refreshes an offline OAuth token and reads quota with drive.file", async () => {
  let apiCalls = 0;
  const fetchImpl = tokenFetch(async (url, options) => {
    apiCalls++;
    assert.match(String(url), /\/drive\/v3\/about\?/);
    assert.equal(options.headers.authorization, "Bearer access-token");
    return jsonResponse({
      storageQuota: {
        limit: "429496729600",
        usage: "107374182400",
        usageInDrive: "96636764160",
      },
    });
  });
  const client = new GoogleDriveClient({ env, fetchImpl });
  const quota = await client.getQuota();
  assert.equal(apiCalls, 1);
  assert.equal(quota.limitBytes, 429496729600);
  assert.equal(quota.usageBytes, 107374182400);
  assert.equal(quota.remainingBytes, 322122547200);
});

test("finds an app-managed Drive folder before creating a duplicate", async () => {
  let creates = 0;
  const fetchImpl = tokenFetch(async (url) => {
    const parsed = new URL(String(url));
    assert.equal(parsed.pathname, "/drive/v3/files");
    assert.match(parsed.searchParams.get("q"), /OFICIO_MOTOR_ARQUIVOS/);
    return jsonResponse({
      files: [{ id: "managed-folder-123", name: "OFICIO_MOTOR_ARQUIVOS", mimeType: "application/vnd.google-apps.folder" }],
    });
  });
  const client = new GoogleDriveClient({ env, fetchImpl });
  const id = await client.ensureFolder("OFICIO_MOTOR_ARQUIVOS");
  assert.equal(id, "managed-folder-123");
  assert.equal(creates, 0);
});

test("creates a private Drive folder under the user's root", async () => {
  let posted;
  const fetchImpl = tokenFetch(async (url, options) => {
    if (!options.method || options.method === "GET") {
      return jsonResponse({ files: [] });
    }
    assert.equal(options.method, "POST");
    posted = JSON.parse(options.body);
    return jsonResponse({
      id: "created-folder-123",
      name: posted.name,
      mimeType: posted.mimeType,
      parents: posted.parents,
    });
  });
  const client = new GoogleDriveClient({ env, fetchImpl });
  const folderId = await client.ensureFolder("OFICIO_MOTOR_BACKUPS_APP");
  assert.equal(folderId, "created-folder-123");
  assert.deepEqual(posted.parents, ["root"]);
  assert.equal(posted.mimeType, "application/vnd.google-apps.folder");
  assert.equal(posted.appProperties.managedBy, "oficio-do-motor");
});

test("resumable upload initiation saves only a trusted Google session URI", async () => {
  const fetchImpl = tokenFetch(async (url, options) => {
    assert.match(String(url), /uploadType=resumable/);
    assert.equal(options.headers["x-upload-content-length"], "1048576");
    const body = JSON.parse(options.body);
    assert.deepEqual(body.parents, ["files-folder-id"]);
    return new Response("", {
      status: 200,
      headers: {
        location: "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id=abc123",
      },
    });
  });
  const client = new GoogleDriveClient({ env, fetchImpl });
  const sessionUri = await client.initiateResumableUpload({
    folderId: "files-folder-id",
    fileName: "motor.jpg",
    mimeType: "image/jpeg",
    sizeBytes: 1048576,
    checksumSha256: "a".repeat(64),
    workshopId: "workshop-1",
    orderId: "order-1",
  });
  assert.match(sessionUri, /^https:\/\/www\.googleapis\.com\/upload\/drive\/v3\/files/);
});

test("rejects a resumable session URI that could direct requests to another host", async () => {
  const client = new GoogleDriveClient({ env, fetchImpl: tokenFetch(async () => {
    throw new Error("fetch must not be called");
  }) });
  await assert.rejects(
    () => client.uploadChunk({
      sessionUri: "https://attacker.example/upload?id=secret",
      startByte: 0,
      totalBytes: 4,
      bytes: new Uint8Array([1, 2, 3, 4]),
    }),
    (error) => error.code === "invalid_upload_session",
  );
});

test("reports the next byte from the Drive 308 resumable response", async () => {
  const fetchImpl = tokenFetch(async (url, options) => {
    assert.equal(options.method, "PUT");
    assert.equal(options.headers["content-range"], "bytes 0-262143/524288");
    return new Response(null, {
      status: 308,
      headers: { range: "bytes=0-262143" },
    });
  });
  const client = new GoogleDriveClient({ env, fetchImpl });
  const result = await client.uploadChunk({
    sessionUri: "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id=abc123",
    startByte: 0,
    totalBytes: 524288,
    bytes: new Uint8Array(262144),
  });
  assert.deepEqual(result, { complete: false, nextByte: 262144 });
});

test("returns private Drive file metadata after a final upload chunk", async () => {
  const fetchImpl = tokenFetch(async (url, options) => {
    assert.equal(options.headers["content-range"], "bytes 0-3/4");
    return jsonResponse({
      id: "drive-file-123456",
      name: "photo.jpg",
      mimeType: "image/jpeg",
      size: "4",
      md5Checksum: "abcd",
    }, 201);
  });
  const client = new GoogleDriveClient({ env, fetchImpl });
  const result = await client.uploadChunk({
    sessionUri: "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id=abc123",
    startByte: 0,
    totalBytes: 4,
    bytes: new Uint8Array([1, 2, 3, 4]),
  });
  assert.equal(result.complete, true);
  assert.equal(result.file.id, "drive-file-123456");
  assert.equal(result.file.size, 4);
});

test("queries upload status without restarting an interrupted transfer", async () => {
  const fetchImpl = tokenFetch(async (url, options) => {
    assert.equal(options.method, "PUT");
    assert.equal(options.headers["content-range"], "bytes */900000");
    return new Response(null, {
      status: 308,
      headers: { range: "bytes=0-524287" },
    });
  });
  const client = new GoogleDriveClient({ env, fetchImpl });
  const result = await client.getUploadStatus({
    sessionUri: "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id=abc123",
    totalBytes: 900000,
  });
  assert.deepEqual(result, { complete: false, nextByte: 524288 });
});

test("downloads private file content without generating a public Drive URL", async () => {
  const fetchImpl = tokenFetch(async (url, options) => {
    assert.equal(options.headers.authorization, "Bearer access-token");
    assert.match(String(url), /\/files\/drive-file-123456\?alt=media$/);
    return new Response(new Uint8Array([255, 216, 255, 217]), {
      status: 200,
      headers: { "content-type": "image/jpeg" },
    });
  });
  const client = new GoogleDriveClient({ env, fetchImpl });
  const result = await client.downloadFile("drive-file-123456");
  assert.equal(result.contentType, "image/jpeg");
  assert.deepEqual(Array.from(result.bytes), [255, 216, 255, 217]);
});

test("refuses invalid Google Drive file IDs before making a request", async () => {
  const client = new GoogleDriveClient({
    env,
    fetchImpl: tokenFetch(async () => {
      throw new Error("fetch must not be called");
    }),
  });
  await assert.rejects(
    () => client.downloadFile("../private"),
    (error) => error.code === "invalid_file_id",
  );
});

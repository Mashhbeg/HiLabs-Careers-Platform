import {
  BadRequestException,
  ConflictException,
  GoneException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
  OnModuleInit,
} from '@nestjs/common';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { createHash, randomUUID } from 'node:crypto';
import { createConnection, type Socket } from 'node:net';
import { DatabaseService } from '../database/database.service.js';

const RESUME_MAX_BYTES = 10 * 1024 * 1024;
const PROFILE_PHOTO_MAX_BYTES = 5 * 1024 * 1024;
const UPLOAD_URL_TTL_SECONDS = 15 * 60;
const DOWNLOAD_URL_TTL_SECONDS = 5 * 60;
const SCAN_CHUNK_BYTES = 64 * 1024;
const MAX_FILE_BYTES = RESUME_MAX_BYTES;
const ALLOWED_RESUME_TYPES = new Map([
  ['application/pdf', '.pdf'],
  [
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    '.docx',
  ],
]);
const ALLOWED_PROFILE_PHOTO_TYPES = new Map([
  ['image/jpeg', '.jpg'],
  ['image/png', '.png'],
  ['image/webp', '.webp'],
]);

type UploadBody = {
  purpose: 'RESUME' | 'PROFILE_PHOTO' | 'ALLOWLIST_CSV';
  filename: string;
  contentType: string;
  sizeBytes: number;
};

type FileRow = {
  id: string;
  ownerUserId: string;
  purpose: string;
  filename: string;
  contentType: string;
  sizeBytes: number;
  storageKey: string;
  status: 'PENDING' | 'READY' | 'REJECTED';
  virusScanStatus: 'PENDING' | 'CLEAN' | 'INFECTED' | 'ERROR';
  uploadExpiresAt: Date | string | null;
  uploadedAt: Date | string | null;
  createdAt: Date | string;
};

@Injectable()
export class FilesService implements OnModuleInit {
  private s3Client?: S3Client;

  constructor(private readonly database: DatabaseService) {}

  async onModuleInit() {
    try {
      const pending = await this.database.query<{ id: string }>(
        `SELECT id
         FROM public.files
         WHERE purpose IN ('RESUME', 'PROFILE_PHOTO', 'ALLOWLIST_CSV')
           AND uploaded_at IS NOT NULL
           AND status = 'PENDING'
           AND virus_scan_status = 'PENDING'
         ORDER BY uploaded_at
         LIMIT 100`,
      );
      for (const row of pending.rows) {
        setImmediate(() => void this.scanAndUpdate(row.id));
      }
    } catch (error) {
      console.error('Resume scan recovery startup error:', error);
    }
  }

  async createUpload(
    ownerUserId: string,
    body: unknown,
    idempotencyKey?: string,
  ): Promise<{ data: Record<string, unknown>; replayed: boolean }> {
    const input = this.validateUploadBody(body);
    if (
      typeof idempotencyKey !== 'string' ||
      idempotencyKey.length < 8 ||
      idempotencyKey.length > 128
    ) {
      throw new BadRequestException({
        statusCode: 400,
        error: 'Bad Request',
        code: 'IDEMPOTENCY_KEY_REQUIRED',
        message: 'Idempotency-Key must contain 8 to 128 characters',
      });
    }
    this.getS3Client();
    const requestHash = createHash('sha256')
      .update(JSON.stringify(input))
      .digest('hex');
    const client = await this.database.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        'SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))',
        [ownerUserId, idempotencyKey],
      );
      const existingResult = await client.query<FileRow & { requestHash: string | null }>(
        `SELECT id,
                owner_user_id AS "ownerUserId",
                purpose,
                filename,
                content_type AS "contentType",
                size_bytes AS "sizeBytes",
                storage_key AS "storageKey",
                status,
                virus_scan_status AS "virusScanStatus",
                upload_expires_at AS "uploadExpiresAt",
                uploaded_at AS "uploadedAt",
                created_at AS "createdAt",
                request_hash AS "requestHash"
         FROM public.files
         WHERE owner_user_id = $1 AND idempotency_key = $2
         FOR UPDATE`,
        [ownerUserId, idempotencyKey],
      );
      let existing: (FileRow & { requestHash: string | null }) | undefined =
        existingResult.rows[0];
      if (existing && Date.now() - new Date(existing.createdAt).getTime() >= 24 * 60 * 60 * 1000) {
        await client.query(
          `UPDATE public.files
           SET idempotency_key = NULL, request_hash = NULL
           WHERE id = $1`,
          [existing.id],
        );
        existing = undefined;
      }
      if (existing) {
        if (existing.requestHash !== requestHash) {
          throw new UnprocessableEntityException({
            statusCode: 422,
            error: 'Unprocessable Entity',
            code: 'IDEMPOTENCY_KEY_REUSED',
            message: 'This Idempotency-Key was already used with a different request',
          });
        }
        if (existing.uploadedAt) {
          throw new ConflictException({
            statusCode: 409,
            error: 'Conflict',
            code: 'UPLOAD_ALREADY_COMPLETED',
            message: 'This upload has already been completed',
          });
        }
        const refreshedExpiry = new Date(Date.now() + UPLOAD_URL_TTL_SECONDS * 1000);
        await client.query(
          'UPDATE public.files SET upload_expires_at = $2 WHERE id = $1',
          [existing.id, refreshedExpiry],
        );
        existing.uploadExpiresAt = refreshedExpiry;
        const uploadUrl = await this.createPutUrl(
          existing.storageKey,
          existing.contentType,
        );
        await client.query('COMMIT');
        return {
          replayed: true,
          data: this.toUploadResponse(existing, uploadUrl),
        };
      }

      const fileId = randomUUID();
      const storagePrefix = input.purpose === 'ALLOWLIST_CSV'
        ? 'allowlists'
        : input.purpose === 'PROFILE_PHOTO'
          ? 'profile-photos'
          : 'resumes';
      const storageKey = `${storagePrefix}/${ownerUserId}/${fileId}`;
      const expiresAt = new Date(Date.now() + UPLOAD_URL_TTL_SECONDS * 1000);
      const insert = await client.query<FileRow>(
        `INSERT INTO public.files (
           id, owner_user_id, purpose, filename, content_type, size_bytes,
           storage_key, status, virus_scan_status, idempotency_key,
           request_hash, upload_expires_at
         )
         VALUES ($1, $2, $10, $3, $4, $5, $6, 'PENDING', 'PENDING', $7, $8, $9)
         RETURNING id,
                   owner_user_id AS "ownerUserId",
                   purpose,
                   filename,
                   content_type AS "contentType",
                   size_bytes AS "sizeBytes",
                   storage_key AS "storageKey",
                   status,
                   virus_scan_status AS "virusScanStatus",
                   upload_expires_at AS "uploadExpiresAt",
                   uploaded_at AS "uploadedAt",
                   created_at AS "createdAt"`,
        [
          fileId,
          ownerUserId,
          input.filename,
          input.contentType,
          input.sizeBytes,
          storageKey,
          idempotencyKey,
          requestHash,
          expiresAt,
          input.purpose,
        ],
      );
      const uploadUrl = await this.createPutUrl(storageKey, input.contentType);
      await client.query('COMMIT');
      return {
        replayed: false,
        data: this.toUploadResponse(insert.rows[0], uploadUrl),
      };
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      if (
        error instanceof UnprocessableEntityException ||
        error instanceof ConflictException ||
        error instanceof ServiceUnavailableException
      ) {
        throw error;
      }
      console.error('Create resume upload error:', error);
      throw new InternalServerErrorException('Unable to create resume upload');
    } finally {
      client.release();
    }
  }

  async completeUpload(ownerUserId: string, fileId: string) {
    const file = await this.getOwnedFile(ownerUserId, fileId, ['RESUME', 'PROFILE_PHOTO', 'ALLOWLIST_CSV']);
    if (file.uploadExpiresAt && new Date(file.uploadExpiresAt).getTime() < Date.now() && !file.uploadedAt) {
      throw new GoneException({
        statusCode: 410,
        error: 'Gone',
        code: 'UPLOAD_URL_EXPIRED',
        message: 'The upload URL has expired; start a new upload',
      });
    }
    if (file.uploadedAt && file.virusScanStatus !== 'ERROR') {
      return {
        message: 'Upload completion already received',
        data: {
          status: file.status,
          virusScanStatus: file.virusScanStatus,
        },
      };
    }

    try {
      const head = await this.getS3Client().send(
        new HeadObjectCommand({
          Bucket: this.getBucketName(),
          Key: file.storageKey,
        }),
      );
      if (Number(head.ContentLength) !== Number(file.sizeBytes)) {
        await this.rejectFile(file.id, 'ERROR');
        throw new UnprocessableEntityException({
          statusCode: 422,
          error: 'Unprocessable Entity',
          code: 'FILE_REJECTED',
          message: 'Uploaded file size does not match the declared size',
        });
      }
      const update = await this.database.query(
        `UPDATE public.files
         SET uploaded_at = COALESCE(uploaded_at, now()),
             status = 'PENDING',
             virus_scan_status = 'PENDING',
             scan_completed_at = NULL,
             updated_at = now()
         WHERE id = $1 AND owner_user_id = $2
         RETURNING id`,
        [file.id, ownerUserId],
      );
      if (update.rows.length === 0) throw new NotFoundException('File not found');
      setImmediate(() => void this.scanAndUpdate(file.id));
      return {
        message: 'File received and queued for scanning',
        data: { status: 'PENDING', virusScanStatus: 'PENDING' },
      };
    } catch (error) {
      if (
        error instanceof NotFoundException ||
        error instanceof GoneException ||
        error instanceof UnprocessableEntityException ||
        error instanceof ServiceUnavailableException
      ) {
        throw error;
      }
      if ((error as { name?: string })?.name === 'NotFound') {
        throw new ConflictException({
          statusCode: 409,
          error: 'Conflict',
          code: 'FILE_UPLOAD_MISSING',
          message: 'Upload the file to the signed URL before completing it',
        });
      }
      console.error('Complete resume upload error:', error);
      throw new InternalServerErrorException('Unable to complete resume upload');
    }
  }

  async getFile(ownerUserId: string, fileId: string) {
    const file = await this.getOwnedFile(ownerUserId, fileId, ['RESUME', 'PROFILE_PHOTO', 'ALLOWLIST_CSV']);
    return { data: this.toFileResponse(file) };
  }

  async getCleanFileBytes(
    ownerUserId: string,
    fileId: string,
    requiredPurpose: 'ALLOWLIST_CSV',
  ): Promise<Buffer> {
    const file = await this.getOwnedFile(ownerUserId, fileId, [requiredPurpose]);
    if (file.purpose !== requiredPurpose) {
      throw new UnprocessableEntityException({
        statusCode: 422,
        error: 'Unprocessable Entity',
        code: 'FILE_PURPOSE_MISMATCH',
        message: `File must have purpose ${requiredPurpose}`,
      });
    }
    this.assertFileReady(file);
    const object = await this.getS3Client().send(
      new GetObjectCommand({ Bucket: this.getBucketName(), Key: file.storageKey }),
    );
    if (!object.Body) throw new InternalServerErrorException('Uploaded file body is missing');
    const bytes = Buffer.from(await object.Body.transformToByteArray());
    if (bytes.length !== Number(file.sizeBytes) || bytes.length > 5 * 1024 * 1024) {
      throw new UnprocessableEntityException({
        statusCode: 422,
        error: 'Unprocessable Entity',
        code: 'FILE_REJECTED',
        message: 'Allowlist CSV is larger than 5 MB or its size changed after scanning',
      });
    }
    return bytes;
  }

  async getDownloadUrl(ownerUserId: string, fileId: string) {
    const file = await this.getOwnedFile(ownerUserId, fileId, ['RESUME', 'PROFILE_PHOTO']);
    this.assertFileReady(file);
    try {
      const url = await getSignedUrl(
        this.getS3Client(),
        new GetObjectCommand({
          Bucket: this.getBucketName(),
          Key: file.storageKey,
        }),
        { expiresIn: DOWNLOAD_URL_TTL_SECONDS },
      );
      return {
        data: {
          url,
          expiresAt: new Date(Date.now() + DOWNLOAD_URL_TTL_SECONDS * 1000).toISOString(),
        },
      };
    } catch (error) {
      if (
        error instanceof ConflictException ||
        error instanceof UnprocessableEntityException ||
        error instanceof ServiceUnavailableException
      ) {
        throw error;
      }
      console.error('Get resume download URL error:', error);
      throw new InternalServerErrorException('Unable to create download URL');
    }
  }

  async deleteFile(ownerUserId: string, fileId: string): Promise<void> {
    const file = await this.getOwnedFile(ownerUserId, fileId, ['RESUME', 'PROFILE_PHOTO']);
    const references = await this.database.query(
      `SELECT EXISTS (
         SELECT 1 FROM public.student_resumes WHERE file_id = $1
       ) OR EXISTS (
         SELECT 1 FROM public.student_profiles WHERE profile_photo_file_id = $1
       ) AS in_use`,
      [file.id],
    );
    if (references.rows[0]?.in_use) {
      throw new ConflictException({
        statusCode: 409,
        error: 'Conflict',
        code: 'FILE_IN_USE',
        message: 'This file is still referenced by a profile or resume',
      });
    }
    try {
      await this.getS3Client().send(
        new DeleteObjectCommand({
          Bucket: this.getBucketName(),
          Key: file.storageKey,
        }),
      );
      await this.database.query(
        'DELETE FROM public.files WHERE id = $1 AND owner_user_id = $2',
        [file.id, ownerUserId],
      );
    } catch (error) {
      if (error instanceof ConflictException || error instanceof ServiceUnavailableException) throw error;
      console.error('Delete uploaded file error:', error);
      throw new InternalServerErrorException('Unable to delete file');
    }
  }

  private async getOwnedFile(
    ownerUserId: string,
    fileId: string,
    allowedPurposes: Array<'RESUME' | 'PROFILE_PHOTO' | 'ALLOWLIST_CSV'> = ['RESUME'],
  ): Promise<FileRow> {
    if (!this.isUuid(fileId)) throw new NotFoundException('File not found');
    const result = await this.database.query<FileRow>(
      `SELECT id,
              owner_user_id AS "ownerUserId",
              purpose,
              filename,
              content_type AS "contentType",
              size_bytes AS "sizeBytes",
              storage_key AS "storageKey",
              status,
              virus_scan_status AS "virusScanStatus",
              upload_expires_at AS "uploadExpiresAt",
              uploaded_at AS "uploadedAt",
              created_at AS "createdAt"
       FROM public.files
       WHERE id = $1 AND owner_user_id = $2 AND purpose = ANY($3::text[])`,
      [fileId, ownerUserId, allowedPurposes],
    );
    if (!result.rows[0]) throw new NotFoundException('File not found');
    return result.rows[0];
  }

  private async scanAndUpdate(fileId: string) {
    try {
      const result = await this.database.query<FileRow>(
        `SELECT id,
                owner_user_id AS "ownerUserId",
                purpose,
                filename,
                content_type AS "contentType",
                size_bytes AS "sizeBytes",
                storage_key AS "storageKey",
                status,
                virus_scan_status AS "virusScanStatus",
                upload_expires_at AS "uploadExpiresAt",
                uploaded_at AS "uploadedAt",
                created_at AS "createdAt"
         FROM public.files
         WHERE id = $1 AND uploaded_at IS NOT NULL AND status = 'PENDING'
         LIMIT 1`,
        [fileId],
      );
      const file = result.rows[0];
      if (!file) return;
      const object = await this.getS3Client().send(
        new GetObjectCommand({ Bucket: this.getBucketName(), Key: file.storageKey }),
      );
      if (!object.Body) throw new Error('R2 returned an empty file body');
      const bytes = Buffer.from(await object.Body.transformToByteArray());
      const maxBytes = file.purpose === 'ALLOWLIST_CSV'
        ? 5 * 1024 * 1024
        : file.purpose === 'PROFILE_PHOTO'
          ? PROFILE_PHOTO_MAX_BYTES
          : MAX_FILE_BYTES;
      if (bytes.length !== Number(file.sizeBytes) || bytes.length > maxBytes) {
        await this.rejectFile(file.id, 'ERROR');
        return;
      }
      if (!this.hasExpectedMagicBytes(file.contentType, bytes)) {
        await this.rejectFile(file.id, 'ERROR');
        return;
      }
      await this.scanFile(file, bytes);
      await this.database.query(
        `UPDATE public.files
         SET status = 'READY', virus_scan_status = 'CLEAN',
             scan_completed_at = now(), updated_at = now()
         WHERE id = $1 AND status = 'PENDING'`,
        [file.id],
      );
    } catch (error) {
      const infected = (error as { virusDetected?: boolean })?.virusDetected === true;
      if (infected) {
        await this.rejectFile(fileId, 'INFECTED');
        return;
      }
      console.error('Resume file scan error:', error);
      await this.database.query(
        `UPDATE public.files
         SET status = 'PENDING', virus_scan_status = 'ERROR', updated_at = now()
         WHERE id = $1 AND status = 'PENDING'`,
        [fileId],
      ).catch((updateError) => console.error('Save file scan error state failed:', updateError));
    }
  }

  private async rejectFile(fileId: string, scanStatus: 'INFECTED' | 'ERROR') {
    await this.database.query(
      `UPDATE public.files
       SET status = 'REJECTED', virus_scan_status = $2,
           scan_completed_at = now(), updated_at = now()
       WHERE id = $1`,
      [fileId, scanStatus],
    );
  }

  private scanFile(file: FileRow, bytes: Buffer): Promise<void> {
    const provider = (process.env.FILE_SCAN_PROVIDER || 'clamav').trim().toLowerCase();
    if (provider === 'clamav') return this.scanWithClamAv(bytes);
    if (provider === 'cloudmersive') return this.scanWithCloudmersive(file, bytes);
    throw new ServiceUnavailableException('File scan provider is not supported');
  }

  private async scanWithCloudmersive(file: FileRow, bytes: Buffer): Promise<void> {
    if (process.env.NODE_ENV === 'production' && process.env.POSTMAN_EMAIL_TEST_MODE !== 'true') {
      throw new ServiceUnavailableException('Cloudmersive scanning is restricted to the enabled Postman test deployment');
    }
    const apiKey = process.env.CLOUDMERSIVE_API_KEY?.trim();
    if (!apiKey) throw new ServiceUnavailableException('Cloudmersive virus scanning is not configured');

    const form = new FormData();
    form.append(
      'inputFile',
      new Blob([new Uint8Array(bytes)], { type: file.contentType }),
      file.filename,
    );

    let response: Response;
    try {
      response = await fetch('https://api.cloudmersive.com/virus/scan/file', {
        method: 'POST',
        headers: { Apikey: apiKey },
        body: form,
        signal: AbortSignal.timeout(30_000),
      });
    } catch {
      throw new ServiceUnavailableException('Cloudmersive virus scanner is unavailable');
    }
    if (!response.ok) {
      throw new ServiceUnavailableException(`Cloudmersive virus scanner returned HTTP ${response.status}`);
    }

    let result: { CleanResult?: unknown; FoundViruses?: unknown };
    try {
      result = await response.json() as { CleanResult?: unknown; FoundViruses?: unknown };
    } catch {
      throw new ServiceUnavailableException('Cloudmersive virus scanner returned an invalid response');
    }
    if (typeof result.CleanResult !== 'boolean') {
      throw new ServiceUnavailableException('Cloudmersive virus scanner returned no clean verdict');
    }
    if (!result.CleanResult) {
      throw Object.assign(new Error('Cloudmersive detected a threat in the uploaded file'), { virusDetected: true });
    }
  }

  private scanWithClamAv(bytes: Buffer): Promise<void> {
    const host = process.env.CLAMAV_HOST || '127.0.0.1';
    const port = Number(process.env.CLAMAV_PORT || 3310);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new ServiceUnavailableException('ClamAV port configuration is invalid');
    }
    return new Promise((resolve, reject) => {
      let response = '';
      let finished = false;
      const socket: Socket = createConnection({ host, port });
      const finish = (error?: Error) => {
        if (finished) return;
        finished = true;
        socket.destroy();
        if (error) reject(error);
        else if (response.includes('FOUND')) {
          reject(Object.assign(new Error('ClamAV detected malware'), { virusDetected: true }));
        } else if (response.includes('OK')) resolve();
        else reject(new Error(`Unexpected ClamAV response: ${response}`));
      };
      socket.setTimeout(60_000, () => finish(new Error('ClamAV scan timed out')));
      socket.once('error', (error) => finish(error));
      socket.on('data', (chunk) => {
        response += chunk.toString('utf8');
        if (response.includes('\0') || response.includes('\n')) finish();
      });
      socket.once('connect', () => {
        socket.write(Buffer.from('zINSTREAM\0', 'ascii'));
        for (let offset = 0; offset < bytes.length; offset += SCAN_CHUNK_BYTES) {
          const chunk = bytes.subarray(offset, offset + SCAN_CHUNK_BYTES);
          const size = Buffer.alloc(4);
          size.writeUInt32BE(chunk.length, 0);
          socket.write(size);
          socket.write(chunk);
        }
        socket.end(Buffer.alloc(4));
      });
    });
  }

  private hasExpectedMagicBytes(contentType: string, bytes: Buffer): boolean {
    if (contentType === 'text/csv') return bytes.length > 0 && !bytes.includes(0);
    if (contentType === 'image/jpeg') {
      return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    }
    if (contentType === 'image/png') {
      return bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    }
    if (contentType === 'image/webp') {
      return bytes.length >= 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP';
    }
    if (contentType === 'application/pdf') {
      return bytes.subarray(0, 5).equals(Buffer.from('%PDF-'));
    }
    if (
      contentType ===
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    ) {
      return (
        bytes.length >= 4 &&
        bytes[0] === 0x50 &&
        bytes[1] === 0x4b &&
        bytes[2] === 0x03 &&
        bytes[3] === 0x04
      );
    }
    return false;
  }

  private validateUploadBody(body: unknown): UploadBody {
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw new UnprocessableEntityException('Request body must be an object');
    }
    const input = body as Record<string, unknown>;
    const allowed = ['purpose', 'filename', 'contentType', 'sizeBytes'];
    const unknownFields = Object.keys(input).filter((field) => !allowed.includes(field));
    if (unknownFields.length > 0) {
      throw new UnprocessableEntityException(
        `Unknown upload field(s): ${unknownFields.join(', ')}`,
      );
    }
    if (input.purpose !== 'RESUME' && input.purpose !== 'PROFILE_PHOTO' && input.purpose !== 'ALLOWLIST_CSV') {
      throw new UnprocessableEntityException(
        'This upload endpoint supports RESUME, PROFILE_PHOTO, or ALLOWLIST_CSV',
      );
    }
    if (
      typeof input.filename !== 'string' ||
      !input.filename.trim() ||
      input.filename.trim().length > 255 ||
      /[\\/]/.test(input.filename)
    ) {
      throw new UnprocessableEntityException(
        'filename must be a plain file name of 1 to 255 characters',
      );
    }
    const allowedTypes = input.purpose === 'RESUME'
      ? ALLOWED_RESUME_TYPES
      : input.purpose === 'PROFILE_PHOTO'
        ? ALLOWED_PROFILE_PHOTO_TYPES
        : new Map([['text/csv', '.csv']]);
    const maxBytes = input.purpose === 'RESUME'
      ? RESUME_MAX_BYTES
      : input.purpose === 'PROFILE_PHOTO'
        ? PROFILE_PHOTO_MAX_BYTES
        : 5 * 1024 * 1024;
    if (typeof input.contentType !== 'string' || !allowedTypes.has(input.contentType)) {
      throw new UnprocessableEntityException(
        input.purpose === 'RESUME'
          ? 'Resume contentType must be application/pdf or the DOCX MIME type'
          : input.purpose === 'PROFILE_PHOTO'
            ? 'Profile photo contentType must be image/jpeg, image/png, or image/webp'
            : 'Allowlist CSV contentType must be text/csv',
      );
    }
    if (
      typeof input.sizeBytes !== 'number' ||
      !Number.isSafeInteger(input.sizeBytes) ||
      input.sizeBytes < 1 ||
      input.sizeBytes > maxBytes
    ) {
      throw new UnprocessableEntityException(
        `sizeBytes must be an integer from 1 to ${maxBytes} for ${input.purpose}`,
      );
    }
    const extension = allowedTypes.get(input.contentType)!;
    if (!input.filename.toLowerCase().endsWith(extension)) {
      throw new UnprocessableEntityException(
        `filename extension must be ${extension} for this contentType`,
      );
    }
    return {
      purpose: input.purpose as UploadBody['purpose'],
      filename: input.filename.trim(),
      contentType: input.contentType,
      sizeBytes: input.sizeBytes,
    };
  }

  private toUploadResponse(file: FileRow, uploadUrl: string) {
    const expiresAt = new Date(file.uploadExpiresAt ?? Date.now() + UPLOAD_URL_TTL_SECONDS * 1000);
    return {
      fileId: file.id,
      uploadUrl,
      method: 'PUT',
      headers: { 'Content-Type': file.contentType },
      expiresAt: expiresAt.toISOString(),
    };
  }

  private toFileResponse(file: FileRow) {
    return {
      fileId: file.id,
      purpose: file.purpose,
      filename: file.filename,
      contentType: file.contentType,
      sizeBytes: Number(file.sizeBytes),
      status: file.status,
      virusScanStatus: file.virusScanStatus,
      createdAt: file.createdAt,
    };
  }

  private assertFileReady(file: FileRow) {
    if (file.status === 'PENDING' && file.virusScanStatus === 'PENDING') {
      throw new ConflictException({
        statusCode: 409,
        error: 'Conflict',
        code: 'FILE_SCAN_PENDING',
        message: 'File is still uploading or being scanned',
      });
    }
    if (file.status !== 'READY' || file.virusScanStatus !== 'CLEAN') {
      throw new UnprocessableEntityException({
        statusCode: 422,
        error: 'Unprocessable Entity',
        code: 'FILE_REJECTED',
        message: 'File is rejected or did not pass its virus scan',
      });
    }
  }

  private async createPutUrl(key: string, contentType: string) {
    return getSignedUrl(
      this.getS3Client(),
      new PutObjectCommand({
        Bucket: this.getBucketName(),
        Key: key,
        ContentType: contentType,
      }),
      { expiresIn: UPLOAD_URL_TTL_SECONDS },
    );
  }

  private getS3Client(): S3Client {
    if (this.s3Client) return this.s3Client;
    const accountId = process.env.R2_ACCOUNT_ID;
    const accessKeyId = process.env.R2_ACCESS_KEY_ID;
    const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY;
    if (!accountId || !accessKeyId || !secretAccessKey || !process.env.R2_BUCKET_NAME) {
      throw new ServiceUnavailableException({
        statusCode: 503,
        error: 'Service Unavailable',
        code: 'FILE_STORAGE_NOT_CONFIGURED',
        message: 'Cloudflare R2 settings are missing from the backend environment',
      });
    }
    this.s3Client = new S3Client({
      region: process.env.R2_REGION || 'auto',
      endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
      forcePathStyle: true,
      credentials: { accessKeyId, secretAccessKey },
    });
    return this.s3Client;
  }

  private getBucketName(): string {
    const bucket = process.env.R2_BUCKET_NAME;
    if (!bucket) {
      throw new ServiceUnavailableException({
        statusCode: 503,
        error: 'Service Unavailable',
        code: 'FILE_STORAGE_NOT_CONFIGURED',
        message: 'R2_BUCKET_NAME is missing from the backend environment',
      });
    }
    return bucket;
  }

  private isUuid(value: string): boolean {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
  }
}

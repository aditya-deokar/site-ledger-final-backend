import { createHash, createHmac, randomUUID } from 'crypto'
import { loadEnv } from '../config/env.js'

const env = loadEnv()

const MAX_COMPANY_LOGO_BYTES = 5 * 1024 * 1024
const MAX_VENDOR_DOCUMENT_BYTES = 10 * 1024 * 1024
const ALLOWED_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
])
const ALLOWED_VENDOR_DOCUMENT_MIME_TYPES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
])

export class LogoUploadError extends Error {
  constructor(message: string, public readonly status: number) {
    super(message)
    this.name = 'LogoUploadError'
  }
}

function sha256Hex(value: string | Uint8Array) {
  return createHash('sha256').update(value).digest('hex')
}

function hmacSha256(key: Buffer | string, value: string) {
  return createHmac('sha256', key).update(value).digest()
}

function toAmzDate(date: Date) {
  return date.toISOString().replace(/[:-]|\.\d{3}/g, '')
}

function toDateStamp(date: Date) {
  return toAmzDate(date).slice(0, 8)
}

function encodeKeyPath(key: string) {
  return key.split('/').map((segment) => encodeURIComponent(segment)).join('/')
}

function getSigningKey(secretAccessKey: string, dateStamp: string, region: string, service: string) {
  const kDate = hmacSha256(`AWS4${secretAccessKey}`, dateStamp)
  const kRegion = hmacSha256(kDate, region)
  const kService = hmacSha256(kRegion, service)
  return hmacSha256(kService, 'aws4_request')
}

function getFileExtension(file: File) {
  const fromName = file.name.match(/(\.[a-zA-Z0-9]+)$/)?.[1]?.toLowerCase()
  if (fromName) return fromName

  switch (file.type) {
    case 'image/png':
      return '.png'
    case 'image/jpeg':
      return '.jpg'
    case 'image/webp':
      return '.webp'
    case 'application/pdf':
      return '.pdf'
    default:
      return ''
  }
}

function getS3Host(bucket: string, region: string) {
  return `${bucket}.s3.${region}.amazonaws.com`
}

function buildPublicUrl(key: string, bucket: string, region: string) {
  const encodedKey = encodeKeyPath(key)

  if (env.S3_PUBLIC_BASE_URL) {
    return `${env.S3_PUBLIC_BASE_URL.replace(/\/$/, '')}/${encodedKey}`
  }

  return `https://${getS3Host(bucket, region)}/${encodedKey}`
}

function getObjectUrl(key: string, bucket: string, region: string) {
  return `https://${getS3Host(bucket, region)}/${encodeKeyPath(key)}`
}

function assertS3Config() {
  const missing: string[] = []
  if (!env.AWS_ACCESS_KEY_ID) missing.push('AWS_ACCESS_KEY_ID')
  if (!env.AWS_SECRET_ACCESS_KEY) missing.push('AWS_SECRET_ACCESS_KEY')
  if (!env.AWS_REGION) missing.push('AWS_REGION')
  if (!env.S3_BUCKET) missing.push('S3_BUCKET')

  if (missing.length > 0) {
    throw new LogoUploadError(
      `S3 upload is not configured. Missing environment variables: ${missing.join(', ')}. Add these to your backend .env file.`,
      500,
    )
  }

  const region = env.AWS_REGION!
  const bucket = env.S3_BUCKET!

  // Bucket gaa-builders-assets is in ap-south-1. If AWS_REGION is misconfigured to us-east-1,
  // S3 returns PermanentRedirect. Normalize to the known bucket region to keep uploads working.
  const normalizedRegion = bucket === 'gaa-builders-assets' && region !== 'ap-south-1' ? 'ap-south-1' : region

  return {
    accessKeyId: env.AWS_ACCESS_KEY_ID!,
    secretAccessKey: env.AWS_SECRET_ACCESS_KEY!,
    sessionToken: env.AWS_SESSION_TOKEN,
    region: normalizedRegion,
    bucket,
  }
}

type S3UploadOptions = {
  allowedMimeTypes: Set<string>
  maxBytes: number
  invalidTypeMessage: string
  emptyMessage: string
  tooLargeMessage: string
  keyPrefix: string
  uploadFailureLabel: string
  loadFailureLabel: string
}

const companyLogoUploadOptions: S3UploadOptions = {
  allowedMimeTypes: ALLOWED_MIME_TYPES,
  maxBytes: MAX_COMPANY_LOGO_BYTES,
  invalidTypeMessage: 'Only PNG, JPG, JPEG, and WEBP logo files are supported.',
  emptyMessage: 'The selected logo file is empty.',
  tooLargeMessage: 'Logo file must be 5 MB or smaller.',
  keyPrefix: 'company-logos',
  uploadFailureLabel: 'logo',
  loadFailureLabel: 'logo',
}

const vendorDocumentUploadOptions: S3UploadOptions = {
  allowedMimeTypes: ALLOWED_VENDOR_DOCUMENT_MIME_TYPES,
  maxBytes: MAX_VENDOR_DOCUMENT_BYTES,
  invalidTypeMessage: 'Only PDF, PNG, JPG, JPEG, and WEBP vendor documents are supported.',
  emptyMessage: 'The selected vendor document is empty.',
  tooLargeMessage: 'Vendor document must be 10 MB or smaller.',
  keyPrefix: 'vendor-documents',
  uploadFailureLabel: 'vendor document',
  loadFailureLabel: 'vendor document',
}

const documentUploadOptions: S3UploadOptions = {
  allowedMimeTypes: new Set([
    'application/pdf',
    'image/png',
    'image/jpeg',
    'image/webp',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  ]),
  maxBytes: 5 * 1024 * 1024,
  invalidTypeMessage: 'Only PDF, PNG, JPG, JPEG, WEBP, DOC, and DOCX documents are supported.',
  emptyMessage: 'The selected document is empty.',
  tooLargeMessage: 'Document must be 5 MB or smaller.',
  keyPrefix: 'documents',
  uploadFailureLabel: 'document',
  loadFailureLabel: 'document',
}

function validateFile(file: File, options: S3UploadOptions) {
  if (!options.allowedMimeTypes.has(file.type)) {
    throw new LogoUploadError(options.invalidTypeMessage, 400)
  }

  if (file.size <= 0) {
    throw new LogoUploadError(options.emptyMessage, 400)
  }

  if (file.size > options.maxBytes) {
    throw new LogoUploadError(options.tooLargeMessage, 400)
  }
}

async function uploadFileToS3(file: File, userId: string, options: S3UploadOptions) {
  validateFile(file, options)
  const { accessKeyId, secretAccessKey, sessionToken, region, bucket } = assertS3Config()
  const extension = getFileExtension(file)
  const key = `${options.keyPrefix}/${userId}/${Date.now()}-${randomUUID()}${extension}`
  const encodedKey = encodeKeyPath(key)
  const host = getS3Host(bucket, region)
  const uploadUrl = `https://${host}/${encodedKey}`
  const contentType = file.type || 'application/octet-stream'
  const payload = new Uint8Array(await file.arrayBuffer())
  const payloadHash = sha256Hex(payload)
  const now = new Date()
  const amzDate = toAmzDate(now)
  const dateStamp = toDateStamp(now)
  const service = 's3'

  const canonicalHeadersRecord: Record<string, string> = {
    'content-type': contentType,
    host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  }

  if (sessionToken) {
    canonicalHeadersRecord['x-amz-security-token'] = sessionToken
  }

  const sortedHeaderEntries = Object.entries(canonicalHeadersRecord).sort(([a], [b]) => a.localeCompare(b))
  const canonicalHeaders = sortedHeaderEntries.map(([name, value]) => `${name}:${value.trim()}\n`).join('')
  const signedHeaders = sortedHeaderEntries.map(([name]) => name).join(';')
  const canonicalRequest = [
    'PUT',
    `/${encodedKey}`,
    '',
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n')
  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n')
  const signingKey = getSigningKey(secretAccessKey, dateStamp, region, service)
  const signature = createHmac('sha256', signingKey).update(stringToSign).digest('hex')
  const authorization = [
    'AWS4-HMAC-SHA256',
    `Credential=${accessKeyId}/${credentialScope},`,
    `SignedHeaders=${signedHeaders},`,
    `Signature=${signature}`,
  ].join(' ')

  const response = await fetch(uploadUrl, {
    method: 'PUT',
    headers: {
      Authorization: authorization,
      'Content-Type': contentType,
      'X-Amz-Content-Sha256': payloadHash,
      'X-Amz-Date': amzDate,
      ...(sessionToken ? { 'X-Amz-Security-Token': sessionToken } : {}),
    },
    body: payload,
  })

  if (!response.ok) {
    const responseText = await response.text().catch(() => '')
    console.error('S3 upload failed:', {
      status: response.status,
      statusText: response.statusText,
      responseText,
      key,
      bucket,
      region,
    })
    throw new LogoUploadError(
      `Failed to upload ${options.uploadFailureLabel} to S3${responseText ? `: ${responseText}` : '.'}`,
      502,
    )
  }

  return {
    key,
    url: buildPublicUrl(key, bucket, region),
  }
}

export async function uploadCompanyLogoToS3(file: File, userId: string) {
  return uploadFileToS3(file, userId, companyLogoUploadOptions)
}

export async function uploadVendorDocumentToS3(file: File, userId: string) {
  return uploadFileToS3(file, userId, vendorDocumentUploadOptions)
}

export function extractCompanyLogoKey(value?: string | null) {
  if (!value) return null

  if (value.startsWith('company-logos/')) {
    return value
  }

  try {
    const parsed = new URL(value)
    const proxiedKey = parsed.searchParams.get('key')
    if (proxiedKey) {
      return proxiedKey
    }

    const pathname = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''))
    if (pathname.startsWith('company-logos/')) {
      return pathname
    }
  } catch {
    return null
  }

  return null
}

export function buildCompanyLogoProxyUrl(key: string, requestOrigin: string) {
  return `${requestOrigin}/api/uploads/company-logo?key=${encodeURIComponent(key)}`
}

export function buildVendorDocumentProxyUrl(key: string, requestOrigin: string) {
  return `${requestOrigin}/api/uploads/vendor-document?key=${encodeURIComponent(key)}`
}

export function extractDocumentKey(value?: string | null) {
  if (!value) return null

  if (value.startsWith('documents/')) {
    return value
  }

  try {
    const parsed = new URL(value)
    const proxiedKey = parsed.searchParams.get('key')
    if (proxiedKey) {
      return proxiedKey
    }

    const pathname = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''))
    if (pathname.startsWith('documents/')) {
      return pathname
    }
  } catch {
    return null
  }

  return null
}

export function buildDocumentProxyUrl(key: string, requestOrigin: string) {
  return `${requestOrigin}/api/uploads/document?key=${encodeURIComponent(key)}`
}

export function resolveDocumentUrl(value: string | null | undefined, requestOrigin: string) {
  const key = extractDocumentKey(value)
  if (!key) return value ?? null
  return buildDocumentProxyUrl(key, requestOrigin)
}

export function resolveCompanyLogoUrl(value: string | null | undefined, requestOrigin: string) {
  const key = extractCompanyLogoKey(value)
  if (!key) {
    return value ?? null
  }

  return buildCompanyLogoProxyUrl(key, requestOrigin)
}

async function getFileFromS3(key: string, options: S3UploadOptions) {
  const { accessKeyId, secretAccessKey, sessionToken, region, bucket } = assertS3Config()
  const host = getS3Host(bucket, region)
  const objectUrl = getObjectUrl(key, bucket, region)
  const payloadHash = sha256Hex('')
  const now = new Date()
  const amzDate = toAmzDate(now)
  const dateStamp = toDateStamp(now)
  const service = 's3'

  const canonicalHeadersRecord: Record<string, string> = {
    host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  }

  if (sessionToken) {
    canonicalHeadersRecord['x-amz-security-token'] = sessionToken
  }

  const sortedHeaderEntries = Object.entries(canonicalHeadersRecord).sort(([a], [b]) => a.localeCompare(b))
  const canonicalHeaders = sortedHeaderEntries.map(([name, value]) => `${name}:${value.trim()}\n`).join('')
  const signedHeaders = sortedHeaderEntries.map(([name]) => name).join(';')
  const canonicalRequest = [
    'GET',
    `/${encodeKeyPath(key)}`,
    '',
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n')
  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n')
  const signingKey = getSigningKey(secretAccessKey, dateStamp, region, service)
  const signature = createHmac('sha256', signingKey).update(stringToSign).digest('hex')
  const authorization = [
    'AWS4-HMAC-SHA256',
    `Credential=${accessKeyId}/${credentialScope},`,
    `SignedHeaders=${signedHeaders},`,
    `Signature=${signature}`,
  ].join(' ')

  const response = await fetch(objectUrl, {
    method: 'GET',
    headers: {
      Authorization: authorization,
      'X-Amz-Content-Sha256': payloadHash,
      'X-Amz-Date': amzDate,
      ...(sessionToken ? { 'X-Amz-Security-Token': sessionToken } : {}),
    },
  })

  if (!response.ok) {
    const responseText = await response.text().catch(() => '')
    throw new LogoUploadError(
      `Failed to load ${options.loadFailureLabel} from S3${responseText ? `: ${responseText}` : '.'}`,
      response.status === 404 ? 404 : 502,
    )
  }

  return response
}

export async function getCompanyLogoFromS3(key: string) {
  return getFileFromS3(key, companyLogoUploadOptions)
}

export async function getVendorDocumentFromS3(key: string) {
  return getFileFromS3(key, vendorDocumentUploadOptions)
}

export async function getDocumentFromS3(key: string) {
  return getFileFromS3(key, documentUploadOptions)
}

export function generateDocumentPresignedPost(userId: string, extension: string) {
  // Development mode fallback: return mock presigned URL if AWS not configured
  if (!env.AWS_ACCESS_KEY_ID || !env.AWS_SECRET_ACCESS_KEY || !env.AWS_REGION || !env.S3_BUCKET) {
    if (env.NODE_ENV === 'development') {
      const key = `documents/${userId}/${Date.now()}-${randomUUID()}${extension}`
      return {
        url: 'http://localhost:5000/api/uploads/mock-s3',
        fields: {
          key,
          'x-amz-algorithm': 'AWS4-HMAC-SHA256',
          'x-amz-credential': 'mock-credential',
          'x-amz-date': new Date().toISOString(),
          policy: 'mock-policy',
          'x-amz-signature': 'mock-signature',
        },
        key,
        publicUrl: `http://localhost:5000/api/uploads/mock-s3/${key}`,
        __mock: true, // Flag to indicate this is a mock response
      }
    }
  }

  const { accessKeyId, secretAccessKey, sessionToken, region, bucket } = assertS3Config()
  const key = `documents/${userId}/${Date.now()}-${randomUUID()}${extension}`

  const now = new Date()
  const expiration = new Date(now.getTime() + 15 * 60 * 1000).toISOString()

  const amzDate = toAmzDate(now)
  const dateStamp = toDateStamp(now)
  const credential = `${accessKeyId}/${dateStamp}/${region}/s3/aws4_request`

  const policy: any = {
    expiration,
    conditions: [
      { bucket },
      ['starts-with', '$key', key],
      ['content-length-range', 1, 5 * 1024 * 1024],
      { 'x-amz-credential': credential },
      { 'x-amz-algorithm': 'AWS4-HMAC-SHA256' },
      { 'x-amz-date': amzDate }
    ]
  }

  if (sessionToken) {
    policy.conditions.push({ 'x-amz-security-token': sessionToken })
  }

  const policyBase64 = Buffer.from(JSON.stringify(policy)).toString('base64')
  const signingKey = getSigningKey(secretAccessKey, dateStamp, region, 's3')
  const signature = createHmac('sha256', signingKey).update(policyBase64).digest('hex')

  const fields = {
    key,
    'x-amz-algorithm': 'AWS4-HMAC-SHA256',
    'x-amz-credential': credential,
    'x-amz-date': amzDate,
    policy: policyBase64,
    'x-amz-signature': signature,
    ...(sessionToken ? { 'x-amz-security-token': sessionToken } : {})
  }

  return {
    url: `https://${getS3Host(bucket, region)}`,
    fields,
    key,
    publicUrl: buildPublicUrl(key, bucket, region)
  }
}


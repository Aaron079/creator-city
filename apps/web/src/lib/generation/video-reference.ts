export function supportsVideoReference(providerId?: string | null, model?: string | null) {
  return providerId === 'volcengine-seedance-video'
    && (model === 'doubao-seedance-2-0-260128' || model === 'doubao-seedance-2-0-fast-260128')
}

// /api/assets/upload always generates a UUID v4 for the uploaded asset.
export function isVideoReferenceAssetId(input: unknown): input is string {
  return typeof input === 'string' && /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(input)
}

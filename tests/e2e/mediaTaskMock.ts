/** Standalone media tasks return saved files, not conversation messages. */
export function mediaTaskResponse(template: any, request: any) {
  const { model, frameImages: _frames, stream: _stream, ...options } = request.options;
  const file = {
    ...template,
    directory: request.fileOutput?.directory,
    tags: request.fileOutput?.tags,
    origin: {
      kind: 'GENERATION',
      operationId: `task:test-${request.task.session}`,
      sourceFileIds: request.task.fileIds || [],
      generation: { model: { provider: request.model, model }, prompt: request.task.prompt, options },
    },
  };
  return {
    result: file.type === 'VIDEO' ? { externalId: 'test-video', fileId: file.id } : [],
    files: [file],
    cost: { status: 'FINAL', amounts: [{ amount: '1', coinId: 'RUB' }] },
  };
}

export function editingModel(source: any) {
  const model = structuredClone(source);
  const fields = model.schema.properties.options.properties;
  Object.assign(fields, {
    isEditing: { type: 'boolean' },
    duration: { type: 'integer', enum: [4, 5, 6, 7, 8, 9, 10] },
    aspectRatio: { type: 'string', enum: ['16:9', '9:16'] },
    inputReferences: {
      type: 'array',
      maxItems: 15,
      items: {
        type: 'object',
        properties: { type: { type: 'string', enum: ['image', 'video'] }, url: { type: 'string' } },
      },
      'x-referenceLimits': { video: { maxItems: 5, minPixels: 407696 } },
    },
  });
  Object.assign(model.schema.properties.task.properties, {
    referenceMode: { type: 'string', enum: ['frames', 'references'] },
    references: { type: 'array', maxItems: 15 },
  });
  return model;
}

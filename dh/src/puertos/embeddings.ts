// Sin modelo de incrustaciones en esta mesa: las notas quedan solo con texto.
export async function embed(_texts: string[]): Promise<Array<Float32Array | null>> {
  return [null];
}

export function vectorToBuffer(vector: Float32Array): Buffer {
  return Buffer.from(vector.buffer, vector.byteOffset, vector.byteLength);
}

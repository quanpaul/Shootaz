import type { Matrix4, Vector3 } from 'three';
export const R: Record<'hip' | 'knee' | 'ankle' | 'toe' | 'shoulder' | 'elbow' | 'wrist' | 'finger', Vector3>;
export const BONES: string[], REST: Record<string, Matrix4>, TH: number, SH: number, UA: number, FA: number;

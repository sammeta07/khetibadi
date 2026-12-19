import { Injectable } from '@angular/core';
import type { FarmInvitation } from '../../../shared/models/invitation.models';

@Injectable({ providedIn: 'root' })
export class FarmsHubContentService {
  assignedChunkLabel(chunks: FarmInvitation['assigned_chunks'] | null | undefined): string {
    return (chunks ?? []).map((chunk) => chunk.chunk_code).join(', ');
  }
}
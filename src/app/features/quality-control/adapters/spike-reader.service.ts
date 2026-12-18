import { inject, Injectable } from '@angular/core';
import { ResultService } from '../../results/services/result.service';
import { savedSpike, SpikeRun } from './results-spike';

@Injectable({ providedIn: 'root' })
export class SpikeReaderService {
  private readonly results = inject(ResultService);

  async read(run: SpikeRun, phase: 'qc-history' | 'qc-source' = 'qc-source') {
    const draft = await this.results.getDraft(run.id, undefined, phase);
    return draft ? savedSpike(run, draft) : null;
  }
}


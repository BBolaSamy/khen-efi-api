import { Injectable } from '@nestjs/common';
import { Db } from '../../../platform/database/db';

export interface ProgramVersionRecord {
  id: string;
  programId: string;
  stage: string;
  skin: string;
  version: number;
  definition: unknown;
}

const SELECT = { id: true, programId: true, version: true, definition: true } as const;

/** program and program_version: reference data, read only at runtime. */
@Injectable()
export class ProgramRepository {
  constructor(private readonly db: Db) {}

  async latestVersionOfProgram(programId: string): Promise<ProgramVersionRecord | null> {
    const row = await this.db.client.programVersion.findFirst({
      where: { programId },
      orderBy: { version: 'desc' },
      select: { ...SELECT, program: { select: { stage: true, skin: true } } },
    });
    return row && { ...row, stage: row.program.stage, skin: row.program.skin };
  }

  async latestVersionForStage(stage: string): Promise<ProgramVersionRecord | null> {
    const row = await this.db.client.programVersion.findFirst({
      where: { program: { stage } },
      orderBy: { version: 'desc' },
      select: { ...SELECT, program: { select: { stage: true, skin: true } } },
    });
    return row && { ...row, stage: row.program.stage, skin: row.program.skin };
  }

  /** A published version never changes (a trigger refuses it), so each is read once (S-077). */
  private readonly versions = new Map<string, ProgramVersionRecord>();

  async versionById(id: string): Promise<ProgramVersionRecord | null> {
    const cached = this.versions.get(id);
    if (cached) return cached;
    const row = await this.db.client.programVersion.findUnique({
      where: { id },
      select: { ...SELECT, program: { select: { stage: true, skin: true } } },
    });
    if (!row) return null;
    const record = { ...row, stage: row.program.stage, skin: row.program.skin };
    this.versions.set(id, record);
    return record;
  }

  async stages(): Promise<string[]> {
    const rows = await this.db.client.program.findMany({
      select: { stage: true },
      orderBy: { stage: 'asc' },
    });
    return rows.map((r) => r.stage);
  }
}

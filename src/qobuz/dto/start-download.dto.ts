import { Transform } from 'class-transformer';
import { IsIn, IsNotEmpty, IsOptional, IsString } from 'class-validator';
import { VALID_QUALITIES, QobuzQuality } from '../qobuz.constants';

export class StartDownloadDto {
  /** A Qobuz share URL, `type:id` shorthand, or bare track id. */
  @IsString()
  @IsNotEmpty()
  reference!: string;

  /** Optional quality override (5, 6, 7 or 27). Defaults to the server default. */
  @IsOptional()
  @Transform(({ value }) => (value === undefined ? undefined : Number(value)))
  @IsIn(VALID_QUALITIES)
  quality?: QobuzQuality;
}

export class PreviewDto {
  @IsString()
  @IsNotEmpty()
  reference!: string;
}

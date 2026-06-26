import { Transform } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';

export const SEARCH_TYPES = ['track', 'album', 'artist', 'playlist'] as const;
export type SearchType = (typeof SEARCH_TYPES)[number];

export class SearchDto {
  @IsString()
  @IsNotEmpty()
  query!: string;

  @IsOptional()
  @IsIn(SEARCH_TYPES)
  type: SearchType = 'album';

  @IsOptional()
  @Transform(({ value }) => (value === undefined ? undefined : Number(value)))
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 20;
}

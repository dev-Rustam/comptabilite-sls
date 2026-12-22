import { Global, Module } from '@nestjs/common';
import { Horloge } from './horloge';
import { Reseau } from './reseau';

@Global()
@Module({ providers: [Horloge, Reseau], exports: [Horloge, Reseau] })
export class CommunModule {}

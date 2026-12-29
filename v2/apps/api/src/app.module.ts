import { Module } from '@nestjs/common';
import { AdministrationModule } from './administration/administration.module';
import { AnnuaireModule } from './annuaire/annuaire.module';
import { AuthModule } from './auth/auth.module';
import { CabinetModule } from './cabinet/cabinet.module';
import { CalculsModule } from './calculs/calculs.module';
import { CommunModule } from './commun/commun.module';
import { ConfigurationModule } from './config/configuration';
import { DepotsModule } from './depots/depots.module';
import { DossierModule } from './dossier/dossier.module';
import { EntretienModule } from './entretien/entretien.module';
import { FichiersModule } from './fichiers/fichiers.module';
import { LectureModule } from './lecture/lecture.module';
import { PrismaModule } from './prisma/prisma.module';
import { QontoModule } from './qonto/qonto.module';
import { RapprochementModule } from './rapprochement/rapprochement.module';
import { RedisModule } from './redis/redis.module';
import { SanteModule } from './sante/sante.module';
import { SecuriteModule } from './securite/securite.module';
import { SupportModule } from './support/support.module';
import { TachesModule } from './taches/taches.module';

@Module({
  imports: [
    ConfigurationModule,
    CommunModule,
    PrismaModule,
    RedisModule,
    TachesModule,
    SecuriteModule,
    SanteModule,
    AuthModule,
    CabinetModule,
    AdministrationModule,
    DossierModule,
    FichiersModule,
    CalculsModule,
    AnnuaireModule,
    LectureModule,
    RapprochementModule,
    QontoModule,
    DepotsModule,
    SupportModule,
    EntretienModule,
  ],
})
export class AppModule {}

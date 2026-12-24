import { bootstrap, reportStartupError } from './bootstrap';

void bootstrap().catch(reportStartupError);

import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpException,
  HttpStatus,
  Post,
} from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeToken } from '../../../domain/ports/OfficeToken';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ConsolePairing } from '../../../domain/services/console-pairing/ConsolePairing';
import { failureView } from '../commands/commands.mappers';
import { PairRequest } from './models/pair-request.model';

/** The header a paired console sends with the commands that need the paired console. */
export const CONSOLE_KEY_HEADER = 'cubo-console-key';

/** How a console becomes the office's: it swaps the code of its link for the office's token and a key of its own. */
@Controller('api/pair')
export class PairingController {
  constructor(
    private readonly pairing: ConsolePairing,
    private readonly office: OfficeToken,
  ) {}

  /**
   * The only route that takes no token: the launch code in the body is what it checks. The request guard has already
   * told a browser's own page from another page by its `Origin`, which proves nothing about who sent it.
   */
  @Post()
  @HttpCode(HttpStatus.OK)
  async pair(@Body() body: unknown): Promise<{ token: string; key: string }> {
    const parsed = PairRequest.safeParse(body);
    if (!parsed.success) throw new BadRequestException({ name: 'InvalidRequestFailure' });
    const [paired, failure] = this.pairing.exchange(parsed.data.code);
    if (failure) {
      const status =
        failure.reason === 'too-many' ? HttpStatus.TOO_MANY_REQUESTS : HttpStatus.UNAUTHORIZED;
      throw new HttpException(failureView(failure), status);
    }
    return { token: await this.office.token(), key: paired.key };
  }

  /** Whether the key this console holds is one the office still holds. */
  @Get('status')
  status(@Headers(CONSOLE_KEY_HEADER) key: string | undefined): { paired: boolean } {
    return { paired: this.pairing.holds(key) };
  }
}

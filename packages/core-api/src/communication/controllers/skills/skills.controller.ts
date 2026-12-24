import type { CommandResult, ParsedCommand } from '@cubo/contract/contract/Commands';
import { Fail, Ok } from '@jsfsi-core/ts-crossplatform';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorLibraryService } from '../../../domain/services/floor-library-service/FloorLibraryService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FolderSkills } from '../../../domain/services/folder-skills/FolderSkills';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SkillAdvisor } from '../../../domain/services/skill-advisor/SkillAdvisor';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SkillLibrary } from '../../../domain/services/skill-library/SkillLibrary';
import { Command, CommandInput, CommandsController } from '../commands/command.decorator';
import { commandResult, settled } from '../commands/commands.mappers';

@CommandsController()
export class SkillsController {
  constructor(
    private readonly skills: SkillLibrary,
    private readonly floorLibrary: FloorLibraryService,
    private readonly folderSkills: FolderSkills,
    private readonly skillAdvisor: SkillAdvisor,
  ) {}

  @Command('skills.add')
  async add(
    @CommandInput('skills.add') { text, floorId }: ParsedCommand<'skills.add'>,
  ): Promise<CommandResult> {
    const [skill, failure] = this.skills.add(text, floorId);
    return commandResult(failure ? Fail(failure) : Ok({ id: skill.id }));
  }

  @Command('skills.update')
  async update(
    @CommandInput('skills.update') { skillId, text }: ParsedCommand<'skills.update'>,
  ): Promise<CommandResult> {
    return commandResult(settled(this.skills.update(skillId, text)));
  }

  /** With a floor, the skill goes from that floor's library; without, from the office's. */
  @Command('skills.remove')
  async remove(
    @CommandInput('skills.remove') { skillId, floorId }: ParsedCommand<'skills.remove'>,
  ): Promise<CommandResult> {
    return commandResult(
      floorId
        ? await this.floorLibrary.removeSkill(skillId, floorId)
        : await this.skills.remove(skillId),
    );
  }

  @Command('skills.copy')
  async copy(
    @CommandInput('skills.copy') { skillId, floorId }: ParsedCommand<'skills.copy'>,
  ): Promise<CommandResult> {
    return commandResult(await this.floorLibrary.copySkill(skillId, floorId));
  }

  @Command('skills.text')
  async text(
    @CommandInput('skills.text') { skillId }: ParsedCommand<'skills.text'>,
  ): Promise<CommandResult> {
    const [text, failure] = this.skills.text(skillId);
    return commandResult(failure ? Fail(failure) : Ok({ text }));
  }

  @Command('skills.file')
  async file(
    @CommandInput('skills.file') { skillId, path }: ParsedCommand<'skills.file'>,
  ): Promise<CommandResult> {
    const [text, failure] = this.skills.file(skillId, path);
    return commandResult(failure ? Fail(failure) : Ok({ text }));
  }

  @Command('skills.folder')
  async folder(
    @CommandInput('skills.folder') { floorId }: ParsedCommand<'skills.folder'>,
  ): Promise<CommandResult> {
    const [skills, failure] = await this.folderSkills.list(floorId);
    return commandResult(failure ? Fail(failure) : Ok({ skills }));
  }

  @Command('skills.suggest')
  async suggest(
    @CommandInput('skills.suggest') type: ParsedCommand<'skills.suggest'>,
  ): Promise<CommandResult> {
    const [skillIds, failure] = await this.skillAdvisor.suggest(type);
    return commandResult(failure ? Fail(failure) : Ok({ skillIds }));
  }
}

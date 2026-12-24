import {
  MAX_SKILL_PROPOSALS,
  MAX_TYPE_PROPOSALS,
  PROPOSAL_KINDS,
  SKILL_STAGING,
} from './LibraryProposals';

describe('LibraryProposals', () => {
  it('stages skills apart from the project’s own .cubo/skills', () => {
    // Assert
    expect(SKILL_STAGING).toBe('.cubo/proposals/skills');
    expect(SKILL_STAGING.startsWith('.cubo/skills')).toBe(false);
  });

  it('limits what a task proposes', () => {
    // Assert
    expect([MAX_TYPE_PROPOSALS, MAX_SKILL_PROPOSALS]).toEqual([5, 10]);
  });

  it('proposes agent types and skills', () => {
    // Assert
    expect(PROPOSAL_KINDS).toEqual(['agentType', 'skill']);
  });
});

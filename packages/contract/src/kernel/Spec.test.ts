import {
  CAPABILITY_DESCRIPTION_MAX,
  CAPABILITY_NAME_MAX,
  DELTA_PICKS,
  DELTA_WHY_MAX,
  EVIDENCE_MAX,
  MAX_CAPABILITIES,
  MAX_DELTAS,
  MAX_REQUIREMENTS,
  MAX_SCENARIOS,
  NOTICE_REQUIREMENTS_MAX,
  REQUIREMENT_STATEMENT_MAX,
  REQUIREMENT_TITLE_MAX,
  SCENARIO_OUTCOMES,
  SCENARIO_PART_MAX,
} from './Spec';

describe('the spec limits', () => {
  it('keep a capability short enough to read at a glance', () => {
    // Assert
    expect({
      CAPABILITY_NAME_MAX,
      CAPABILITY_DESCRIPTION_MAX,
      REQUIREMENT_TITLE_MAX,
      REQUIREMENT_STATEMENT_MAX,
      SCENARIO_PART_MAX,
      MAX_SCENARIOS,
      MAX_REQUIREMENTS,
      MAX_CAPABILITIES,
    }).toEqual({
      CAPABILITY_NAME_MAX: 80,
      CAPABILITY_DESCRIPTION_MAX: 200,
      REQUIREMENT_TITLE_MAX: 120,
      REQUIREMENT_STATEMENT_MAX: 600,
      SCENARIO_PART_MAX: 300,
      MAX_SCENARIOS: 10,
      MAX_REQUIREMENTS: 50,
      MAX_CAPABILITIES: 100,
    });
  });
});

describe('the intended change limits', () => {
  it('keep a task’s intended change and its evidence short enough to review', () => {
    // Assert
    expect({
      MAX_DELTAS,
      EVIDENCE_MAX,
      DELTA_WHY_MAX,
      NOTICE_REQUIREMENTS_MAX,
      SCENARIO_OUTCOMES,
      DELTA_PICKS,
    }).toEqual({
      MAX_DELTAS: 20,
      EVIDENCE_MAX: 2000,
      DELTA_WHY_MAX: 300,
      NOTICE_REQUIREMENTS_MAX: 10,
      SCENARIO_OUTCOMES: ['verified', 'failed'],
      DELTA_PICKS: ['apply', 'skip'],
    });
  });
});

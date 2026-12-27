import { homedir, userInfo } from 'node:os';

import { NodeAccountDetails } from './NodeAccountDetails';

describe('NodeAccountDetails', () => {
  it('gives the home folder and the name of the account the office runs as', () => {
    // Act
    const account = new NodeAccountDetails().account();

    // Assert
    expect(account).toEqual({ home: homedir(), user: userInfo().username });
  });

  it('gives no name when the system does not know the account', () => {
    // Arrange
    class Unknown extends NodeAccountDetails {
      protected override readonly name = (): string => {
        throw new Error('no such user');
      };
    }

    // Act
    const account = new Unknown().account();

    // Assert
    expect(account).toEqual({ home: homedir(), user: '' });
  });
});

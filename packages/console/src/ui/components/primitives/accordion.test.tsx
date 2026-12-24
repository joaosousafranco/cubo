import { render, screen } from '@testing-library/react';

import { setupUser } from '../../../../test/user';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from './accordion';

describe('accordion', () => {
  it('opens one answer at a time', async () => {
    // Arrange
    const user = setupUser();
    render(
      <Accordion type="single" collapsible>
        <AccordionItem value="a">
          <AccordionTrigger>First</AccordionTrigger>
          <AccordionContent>First answer</AccordionContent>
        </AccordionItem>
        <AccordionItem value="b">
          <AccordionTrigger>Second</AccordionTrigger>
          <AccordionContent>Second answer</AccordionContent>
        </AccordionItem>
      </Accordion>,
    );

    // Act
    await user.click(screen.getByRole('button', { name: 'First' }));
    await user.click(screen.getByRole('button', { name: 'Second' }));

    // Assert
    expect(screen.getByText('Second answer')).toBeVisible();
    expect(screen.queryByText('First answer')).not.toBeInTheDocument();
  });
});

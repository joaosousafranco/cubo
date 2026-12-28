/**
 * The real Radix Select and modal DropdownMenu the console uses, each as a page's button that opens on the press. Built
 * into one script for the Chrome tests; `location.hash` says which to show.
 */
import { DropdownMenu, Select } from 'radix-ui';
import { createElement as h } from 'react';
import { createRoot } from 'react-dom/client';

const select = () =>
  h(
    Select.Root,
    null,
    h(Select.Trigger, { 'aria-label': 'Fruit' }, h(Select.Value, { placeholder: 'Pick a fruit' })),
    h(
      Select.Portal,
      null,
      h(
        Select.Content,
        null,
        h(
          Select.Viewport,
          null,
          ['Apple', 'Pear'].map((fruit) =>
            h(Select.Item, { key: fruit, value: fruit }, h(Select.ItemText, null, fruit)),
          ),
        ),
      ),
    ),
  );

const menu = () =>
  h(
    DropdownMenu.Root,
    null,
    h(DropdownMenu.Trigger, null, 'Actions'),
    h(
      DropdownMenu.Portal,
      null,
      h(
        DropdownMenu.Content,
        null,
        h(DropdownMenu.Item, { onSelect: () => document.body.append('Chose Rename') }, 'Rename'),
      ),
    ),
  );

// Straight into the body: what a modal menu hides from screen readers then includes its own button.
createRoot(document.body).render(location.hash === '#select' ? select() : menu());

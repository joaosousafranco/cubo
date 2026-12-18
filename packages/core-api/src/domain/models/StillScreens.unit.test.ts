import { aDesign } from '../../../test/builders';
import { TestModels } from '../../../test/TestModels';

const models = new TestModels();

const screen = (title: string, html: string) => ({ id: title, title, html });

describe('StillScreens', () => {
  describe('stillScreens', () => {
    it('names the screens nothing in them answers a click, by option and title', () => {
      // Arrange
      const design = aDesign({
        options: [
          {
            id: 'a',
            label: 'List',
            screens: [
              screen('Picture', '<div class="item hover">Buy milk</div>'),
              screen('Script', '<ul></ul><script>render()</script>'),
              screen('Script with attributes', '<script type="module">go()</script>'),
            ],
          },
          {
            id: 'b',
            label: 'Board',
            screens: [
              screen('Handler', '<button onclick="add()">Add</button>'),
              screen('Screen link', '<button data-screen="2">Next</button>'),
              screen('Anchor', "<a href='#screen-2'>Next</a>"),
              screen('Words only', '<p>Press the button onward to the script tag</p>'),
            ],
          },
        ],
      });

      // Act
      const still = models.stillScreens.stillScreens(design);

      // Assert
      expect(still).toEqual(['A "Picture"', 'B "Words only"']);
    });

    it('finds none in a deck', () => {
      // Act
      const still = models.stillScreens.stillScreens(aDesign({ kind: 'deck', options: [] }));

      // Assert
      expect(still).toEqual([]);
    });
  });
});

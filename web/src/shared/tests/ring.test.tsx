import { render } from '@testing-library/react';
import { expect, test } from 'vitest';
import { Ring } from '../components/ui/index.ts';

const RADIUS = 71;
const TURN = 2 * Math.PI * RADIUS;
const GAP = 3;

function draw(arcs: Parameters<typeof Ring>[0]['arcs'], total: number) {
  const { container } = render(<Ring arcs={arcs} total={total} size={164} thickness={22} />);
  return Array.from(container.querySelectorAll('.ring__arc'), (arc) => ({
    length: Number(arc.getAttribute('stroke-dasharray')?.split(' ')[0]),
    start: arc.getAttribute('transform'),
  }));
}

test('FR-14 each part takes its share of the turn and starts where the one before ends', () => {
  const arcs = draw(
    [
      { tone: 'blue', value: 2 },
      { tone: 'blue-soft', value: 1 },
      { tone: 'track', value: 1 },
    ],
    4,
  );

  expect(arcs.map(({ start }) => start)).toEqual(['rotate(-90 82 82)', 'rotate(90 82 82)', 'rotate(180 82 82)']);
  expect(arcs[0]?.length).toBeCloseTo(TURN / 2 - GAP);
  expect(arcs[1]?.length).toBeCloseTo(TURN / 4 - GAP);
});

test('FR-14 a single part that is everything closes the ring', () => {
  const [arc] = draw([{ tone: 'blue', value: 4 }], 4);

  expect(arc?.length).toBeCloseTo(TURN);
});

test('FR-14 a part that is almost nothing does not go backwards', () => {
  const [, small] = draw(
    [
      { tone: 'blue', value: 19_999 },
      { tone: 'track', value: 1 },
    ],
    20_000,
  );

  expect(small?.length).toBe(0);
});

test('FR-14 with nothing counted there is only the track', () => {
  const { container } = render(<Ring arcs={[{ tone: 'blue', value: 0 }]} total={1} size={58} thickness={8} />);

  expect(container.querySelector('.ring__track')).not.toBeNull();
  expect(container.querySelector('.ring__arc')).toBeNull();
});

test('FR-14 a part with nothing does not separate the ring', () => {
  const arcs = draw(
    [
      { tone: 'blue', value: 4 },
      { tone: 'track', value: 0 },
    ],
    4,
  );

  expect(arcs).toHaveLength(1);
  expect(arcs[0]?.length).toBeCloseTo(TURN);
});

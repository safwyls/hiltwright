// @vitest-environment jsdom
// The page and hook tests' setup works: React renders into jsdom, and user-event drives it.
import { afterEach, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';

afterEach(cleanup);

function Counter() {
  const [n, setN] = useState(0);
  return <button type="button" onClick={() => setN(n + 1)}>Pressed {n}</button>;
}

it('renders a component and clicks it', async () => {
  render(<Counter />);
  await userEvent.click(screen.getByRole('button'));
  expect(screen.getByRole('button').textContent).toBe('Pressed 1');
});

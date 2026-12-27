import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { HomeLinks } from './HomeLinks';

const W = '0x1111111111111111111111111111111111111111';

describe('Desktop Home pieces of HomeLinks', () => {
  it('deskInvite is only the Share GoodCash card, and it opens the share pop-up', () => {
    render(<HomeLinks language="en" wallet={W} part="deskInvite" />);
    expect(screen.queryByText('Learn about GoodCash')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Help/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /share goodcash/i }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('deskLearn shows five links (Share GoodCash is one now) with no View tips button, and each tile explains', () => {
    render(<HomeLinks language="en" wallet={W} part="deskLearn" />);
    expect(screen.getByRole('heading', { name: 'Questions?' })).toBeInTheDocument();
    const tiles = screen.getByRole('group', { name: 'More about GoodCash' });
    expect(tiles.querySelectorAll('button')).toHaveLength(5);
    expect(screen.queryByText(/view tips/i)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /share goodcash/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /how it works/i }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('with no wallet there is no Invite card and no Vote tile', () => {
    const { container } = render(<HomeLinks language="en" wallet={null} part="deskInvite" />);
    expect(container).toBeEmptyDOMElement();
    render(<HomeLinks language="en" wallet={null} part="deskLearn" />);
    expect(screen.getByRole('group', { name: 'More about GoodCash' }).querySelectorAll('button')).toHaveLength(3);
  });
});

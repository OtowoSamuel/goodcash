import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { ProfileIntro, ProfileModal } from './Profile';
import { ProfileSaveError, buildProfileMessage, avatarUrl, type Profile } from '../lib/profile';

const me: Profile = { name: 'brightpalm27', avatar: 3, nextNameChangeAt: null };

describe('"This is you"', () => {
  it('shows the avatar and @name, and Looks good / Change do what they say', () => {
    const onDone = vi.fn();
    const onChange = vi.fn();
    render(<ProfileIntro profile={me} onDone={onDone} onChange={onChange} />);
    expect(screen.getByText('@brightpalm27')).toBeInTheDocument();
    expect(document.querySelector('img.gc-avatar')).toHaveAttribute('src', '/avatars/3.png');
    fireEvent.click(screen.getByRole('button', { name: 'Looks good' }));
    expect(onDone).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Change' }));
    expect(onChange).toHaveBeenCalledTimes(1);
  });
});

describe('Your profile', () => {
  it('picking an avatar and saving sends only what changed', async () => {
    const save = vi.fn().mockResolvedValue({ ...me, avatar: 7 });
    const onSaved = vi.fn();
    render(<ProfileModal wallet="0xabc" profile={me} onClose={vi.fn()} onSaved={onSaved} save={save} />);
    expect(screen.getAllByRole('radio')).toHaveLength(11);
    fireEvent.click(screen.getByRole('radio', { name: 'Avatar 8' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith({ ...me, avatar: 7 }));
    expect(save).toHaveBeenCalledWith('0xabc', { avatar: 7 });
  });

  it('a bad name is caught before asking the wallet to sign', () => {
    const save = vi.fn();
    render(<ProfileModal wallet="0xabc" profile={me} onClose={vi.fn()} onSaved={vi.fn()} save={save} />);
    fireEvent.change(screen.getByLabelText('Your name'), { target: { value: 'ab' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(save).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('3 to 20 small letters or numbers');
  });

  it('a taken name says so in plain words', async () => {
    const save = vi.fn().mockRejectedValue(new ProfileSaveError('name_taken'));
    render(<ProfileModal wallet="0xabc" profile={me} onClose={vi.fn()} onSaved={vi.fn()} save={save} />);
    fireEvent.change(screen.getByLabelText('Your name'), { target: { value: 'Tunde' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Someone already has that name'));
    expect(save).toHaveBeenCalledWith('0xabc', { name: 'tunde' });
  });

  it('a taken name offers free names close to it; tapping one fills it in', async () => {
    const save = vi.fn().mockRejectedValueOnce(new ProfileSaveError('name_taken', null, ['otto1', 'otto3', 'otto4'])).mockResolvedValue({ ...me, name: 'otto3' });
    const onSaved = vi.fn();
    render(<ProfileModal wallet="0xabc" profile={me} onClose={vi.fn()} onSaved={onSaved} save={save} />);
    fireEvent.change(screen.getByLabelText('Your name'), { target: { value: 'otto' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    fireEvent.click(await screen.findByRole('button', { name: '@otto3' }));
    expect(screen.getByLabelText('Your name')).toHaveValue('otto3');
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith({ ...me, name: 'otto3' }));
    expect(save).toHaveBeenLastCalledWith('0xabc', { name: 'otto3' });
  });

  it('within a month of a change, the name is locked and says when it opens again', () => {
    const later = Date.UTC(2027, 0, 15, 12);
    render(<ProfileModal wallet="0xabc" profile={{ ...me, nextNameChangeAt: later }} onClose={vi.fn()} onSaved={vi.fn()} save={vi.fn()} />);
    expect(screen.getByLabelText('Your name')).toHaveAttribute('readonly');
    expect(screen.getByText(/You can change your name again on 15 Jan/)).toBeInTheDocument();
  });

  it('nothing changed: Save just closes, with no signature', () => {
    const save = vi.fn();
    const onClose = vi.fn();
    render(<ProfileModal wallet="0xabc" profile={me} onClose={onClose} onSaved={vi.fn()} save={save} />);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(save).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });
});

describe('profile message', () => {
  it('matches the server text exactly (services/orders/src/profile.test.ts has the same string)', () => {
    expect(buildProfileMessage('0xABCdef0000000000000000000000000000000001', { name: 'tunde', avatar: 2 }, Date.UTC(2026, 11, 21, 9, 30, 15, 500))).toBe(
      'Update your GoodCash profile.\n\nName: @tunde\nAvatar: 3\nWallet: 0xabcdef0000000000000000000000000000000001\nIssued at: 2026-12-21T09:30:15Z',
    );
    expect(avatarUrl(12)).toBe('/avatars/1.png');
  });
});

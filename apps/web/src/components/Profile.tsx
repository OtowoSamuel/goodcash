import React, { useState } from 'react';
import { Modal } from './Modal';
import {
  AVATAR_COUNT,
  NAME_RULE,
  ProfileSaveError,
  avatarUrl,
  saveErrorText,
  saveProfile,
  type Profile
} from '../lib/profile';

/** A round avatar picture (Notionists by Zoish, CC0; public/avatars) */
export const Avatar: React.FC<{ index: number; size?: number; className?: string }> = ({
  index,
  size = 30,
  className
}) => (
  <img
    src={avatarUrl(index)}
    width={size}
    height={size}
    alt=""
    className={`gc-avatar${className ? ` ${className}` : ''}`}
    draggable={false}
  />
);

/** "This is you": shown once, after a first win or on the second visit (board "Your avatar and @name"). */
export const ProfileIntro: React.FC<{
  profile: Profile;
  onDone: () => void;
  onChange: () => void;
}> = ({ profile, onDone, onChange }) => (
  <Modal
    label="This is you"
    title="This is you"
    onClose={onDone}
    z={95}
    footer={
      <div className="gc-explain__actions">
        <button type="button" className="gc-btn gc-hit" onClick={onDone}>
          Looks good
        </button>
        <button type="button" className="gc-btn gc-btn--white gc-hit" onClick={onChange}>
          Change
        </button>
      </div>
    }
  >
    <div className="gc-pintro">
      <Avatar index={profile.avatar} size={96} />
      <div className="gc-pintro__name">@{profile.name}</div>
      <p className="gc-pintro__text">
        This is how you show up on GoodCash. Change your avatar any time, and your name once a
        month.
      </p>
    </div>
  </Modal>
);

/** Pick an avatar and edit the name. One free signature saves both. */
export const ProfileModal: React.FC<{
  wallet: string;
  profile: Profile;
  onClose: () => void;
  onSaved: (p: Profile) => void;
  save?: typeof saveProfile;
}> = ({ wallet, profile, onClose, onSaved, save = saveProfile }) => {
  const [avatar, setAvatar] = useState(profile.avatar);
  const [name, setName] = useState(profile.name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ideas, setIdeas] = useState<string[]>([]);
  const clean = name.trim().replace(/^@/, '').toLowerCase();
  const nameChanged = clean !== profile.name;
  const nameLocked = profile.nextNameChangeAt !== null && profile.nextNameChangeAt > Date.now();
  const nameOk = NAME_RULE.test(clean);
  const changed = nameChanged || avatar !== profile.avatar;

  const submit = async () => {
    if (!changed) return onClose();
    if (nameChanged && !nameOk) return setError(saveErrorText('name_invalid'));
    setBusy(true);
    setError(null);
    setIdeas([]);
    try {
      const saved = await save(wallet, {
        ...(nameChanged ? { name: clean } : {}),
        ...(avatar !== profile.avatar ? { avatar } : {})
      });
      onSaved(saved);
    } catch (e) {
      const err = e instanceof ProfileSaveError ? e : new ProfileSaveError('error');
      setError(
        err.code === 'name_taken' && err.suggestions.length === 0
          ? 'Someone already has that name. Try another.'
          : saveErrorText(err.code, err.nextNameChangeAt)
      );
      setIdeas(err.code === 'name_taken' ? err.suggestions : []);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      label="Your profile"
      title="Your profile"
      onClose={onClose}
      z={96}
      footer={
        <button
          type="button"
          className="gc-btn gc-hit"
          style={{ width: '100%', height: 50 }}
          onClick={() => void submit()}
          disabled={busy}
        >
          {busy ? 'Check your wallet…' : 'Save'}
        </button>
      }
    >
      <p className="gc-pmodal__hint">Pick the one that looks like you.</p>
      <div className="gc-pmodal__grid" role="radiogroup" aria-label="Avatar">
        {Array.from({ length: AVATAR_COUNT }, (_, i) => (
          <button
            key={i}
            type="button"
            role="radio"
            aria-checked={avatar === i}
            aria-label={`Avatar ${i + 1}`}
            className={`gc-pmodal__pick gc-hit${avatar === i ? ' gc-pmodal__pick--on' : ''}`}
            onClick={() => setAvatar(i)}
          >
            <Avatar index={i} size={64} />
          </button>
        ))}
      </div>
      <div className="gc-pmodal__name">
        <label className="gc-pmodal__label" htmlFor="gc-pname">
          Your name
        </label>
        <div className={`gc-pmodal__field${nameLocked ? ' gc-pmodal__field--locked' : ''}`}>
          <span aria-hidden="true">@</span>
          <input
            id="gc-pname"
            value={name}
            onChange={(e) => {
              setName(e.target.value.replace(/\s/g, ''));
              setIdeas([]);
            }}
            maxLength={21}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            readOnly={nameLocked}
          />
        </div>
        <p className="gc-pmodal__help">
          {nameLocked
            ? saveErrorText('name_wait', profile.nextNameChangeAt)
            : '3 to 20 small letters or numbers. You can change it once a month.'}
        </p>
        {error && (
          <p className="gc-pmodal__err" role="alert">
            {error}
          </p>
        )}
        {ideas.length > 0 && (
          <div className="gc-pmodal__ideas" aria-label="Free names">
            {ideas.map((n) => (
              <button
                key={n}
                type="button"
                className="gc-pmodal__idea gc-hit"
                onClick={() => {
                  setName(n);
                  setIdeas([]);
                  setError(null);
                }}
              >
                @{n}
              </button>
            ))}
          </div>
        )}
      </div>
    </Modal>
  );
};

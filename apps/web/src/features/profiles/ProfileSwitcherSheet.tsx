import type { ProfileRecord } from '@nutrilens/shared';
import { CloseIcon, PlusIcon } from '../../components/Icons.js';
import { useEscapeKey } from '../../lib/useEscapeKey.js';

export interface ProfileSwitcherSheetProps {
  profiles: readonly ProfileRecord[];
  activeProfileId: string;
  onSelect: (profileId: string) => void;
  onEditActive: () => void;
  onAddMember: () => void;
  onClose: () => void;
}

function profileModeBadge(profile: ProfileRecord): string {
  if (profile.age_group === 'under_18') return 'Under-18 · Plate Balance';
  if (profile.clinical_exclusion) return 'Clinical · Breakdown Only';
  if (profile.numbers_hidden_mode) return 'Numbers-Hidden';
  const tags: string[] = [];
  if (profile.age_group === 'senior_60_plus') tags.push('60+');
  if (profile.condition_modes.includes('diabetes_awareness')) tags.push('Diabetes');
  if (profile.condition_modes.includes('bp_awareness')) tags.push('BP');
  return tags.length > 0 ? tags.join(' · ') : profile.goal.replace('_', ' ');
}

export function ProfileSwitcherSheet({
  profiles,
  activeProfileId,
  onSelect,
  onEditActive,
  onAddMember,
  onClose,
}: ProfileSwitcherSheetProps) {
  useEscapeKey(true, onClose);
  return (
    <div className="sheet-backdrop" role="dialog" aria-modal="true" aria-label="Switch family profile">
      <div className="sheet-panel stack-md">
        <div className="row-between">
          <h2 className="nl-heading">Household Profiles</h2>
          <button type="button" className="nl-icon-btn" aria-label="Close" onClick={onClose}>
            <CloseIcon />
          </button>
        </div>

        <div className="stack-sm">
          {profiles.map((profile) => {
            const isActive = profile.id === activeProfileId;
            return (
              <button
                key={profile.id}
                type="button"
                className={isActive ? 'profile-row profile-row-active' : 'profile-row'}
                onClick={() => {
                  onSelect(profile.id);
                  onClose();
                }}
              >
                <div className="stack-xs">
                  <span className="profile-row-name">{profile.name}</span>
                  <span className="profile-row-meta">{profileModeBadge(profile)}</span>
                </div>
                {isActive ? <span className="nl-pill nl-pill-emerald">Active</span> : null}
              </button>
            );
          })}
        </div>

        <div className="sheet-actions">
          <button
            type="button"
            className="nl-btn-glass"
            onClick={() => {
              onClose();
              onEditActive();
            }}
          >
            Edit Active
          </button>
          <button
            type="button"
            className="nl-btn-primary"
            onClick={() => {
              onClose();
              onAddMember();
            }}
          >
            <PlusIcon />
            <span>Add Family Member</span>
          </button>
        </div>
      </div>
    </div>
  );
}

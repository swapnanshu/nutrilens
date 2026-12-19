import type { HouseRecipeRecord } from '@nutrilens/shared';
import { CloseIcon, StarIcon, TrashIcon } from '../../components/Icons.js';
import { useEscapeKey } from '../../lib/useEscapeKey.js';

export interface HouseRecipesModalProps {
  recipes: readonly HouseRecipeRecord[];
  onUseRecipe: (recipe: HouseRecipeRecord) => void;
  onDeleteRecipe: (recipeId: string) => void;
  onClose: () => void;
}

export function HouseRecipesModal({
  recipes,
  onUseRecipe,
  onDeleteRecipe,
  onClose,
}: HouseRecipesModalProps) {
  useEscapeKey(true, onClose);
  return (
    <div className="sheet-backdrop" role="dialog" aria-modal="true" aria-label="Manage House Recipes">
      <div className="sheet-panel stack-md">
        <div className="row-between">
          <h2 className="nl-heading">House Recipes</h2>
          <button type="button" className="nl-icon-btn" aria-label="Close" onClick={onClose}>
            <CloseIcon />
          </button>
        </div>

        {recipes.length === 0 ? (
          <p className="nl-muted">
            No saved House Recipes yet. Build a plate and tap &ldquo;★ Save Combo&rdquo; on the
            Confirm Sheet to save recurring home dishes or full thalis for 1-tap logging.
          </p>
        ) : (
          <div className="stack-sm">
            {recipes.map((recipe) => (
              <div key={recipe.id} className="recipe-manage-row">
                <button
                  type="button"
                  className="recipe-manage-main"
                  onClick={() => {
                    onClose();
                    onUseRecipe(recipe);
                  }}
                >
                  <span className="hit-title">
                    <StarIcon className="inline-star" /> {recipe.name}
                  </span>
                  <span className="hit-meta">
                    {recipe.kind === 'meal_combo' ? 'Meal Combo' : 'Single Dish'} ·{' '}
                    {recipe.items.length} {recipe.items.length === 1 ? 'item' : 'items'}
                  </span>
                </button>
                <button
                  type="button"
                  className="nl-icon-btn"
                  aria-label={`Delete ${recipe.name}`}
                  onClick={() => onDeleteRecipe(recipe.id)}
                >
                  <TrashIcon />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

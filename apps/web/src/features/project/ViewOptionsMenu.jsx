import {
  Button as RacButton,
  Header,
  Menu,
  MenuItem,
  MenuSection,
  MenuTrigger,
  Popover,
  Separator,
  Text,
} from 'react-aria-components';
import { PROJECT_VIEWS, SORT_MODES } from '@onward/domain';
import { useCommand } from '../../api/useCommand.js';
import { useT } from '../../i18n/index.js';
import buttonStyles from '../../ui/Button.module.css';
import { cx } from '../../ui/cx.js';
import { Icon } from '../../ui/Icon.jsx';
import menuStyles from '../../ui/Menu.module.css';
import styles from './ViewOptionsMenu.module.css';
import { useViewPrefs, useViewPrefsStore } from './viewPrefs.js';

/**
 * N9: „Zobrazení“ v hlavičce projektu: řazení (jedna volba) a „Skrýt dokončené“.
 * N14: rozvržení seznam / nástěnka. Na rozdíl od řazení je to atribut projektu na serveru
 * (`project.view`), takže platí na všech zařízeních.
 * Vybraná položka má fajfku, ne jen barvu. Tlačítko ukazuje změněný stav i textem.
 * @param {{ projectId: string, view: 'list' | 'board' }} props
 */
export function ViewOptionsMenu({ projectId, view }) {
  const t = useT();
  const run = useCommand();
  const { sort, hideDone } = useViewPrefs(projectId);
  const update = useViewPrefsStore((s) => s.update);

  const parts = [];
  if (sort !== 'manual') parts.push(t(`projectView.sort.${sort}`));
  if (hideDone) parts.push(t('projectView.hideDone'));
  const text = parts.length ? parts.join(' · ') : t('projectView.button');
  const state = [
    t(`projectView.layout.${view}`),
    t(`projectView.sort.${sort}`),
    ...(hideDone ? [t('projectView.hideDone')] : []),
  ];

  return (
    <MenuTrigger>
      <RacButton
        aria-label={t('projectView.buttonLabel', { state: state.join(', ') })}
        className={cx(buttonStyles.btn, buttonStyles.ghost, parts.length && styles.active)}
      >
        <Icon name={view === 'board' ? 'board' : 'list'} />
        <span className={styles.label}>{text}</span>
        {parts.length ? <span className={styles.dot} aria-hidden="true" /> : null}
      </RacButton>
      <Popover placement="bottom end" className={menuStyles.popover}>
        <Menu className={menuStyles.menu} aria-label={t('projectView.button')}>
          <MenuSection
            selectionMode="single"
            disallowEmptySelection
            selectedKeys={[view]}
            onSelectionChange={(keys) => {
              const [next] = keys;
              if (next && next !== view) run('project.view', { id: projectId, view: next });
            }}
          >
            <Header className={styles.heading}>{t('projectView.layoutHeading')}</Header>
            {PROJECT_VIEWS.map((layout) => (
              <MenuItem
                key={layout}
                id={layout}
                textValue={t(`projectView.layout.${layout}`)}
                className={menuStyles.item}
              >
                {({ isSelected }) => (
                  <>
                    <Check selected={isSelected} />
                    <span className={menuStyles.text}>
                      <Text slot="label">{t(`projectView.layout.${layout}`)}</Text>
                      <Text slot="description" className={menuStyles.description}>
                        {t(`projectView.layoutHint.${layout}`)}
                      </Text>
                    </span>
                  </>
                )}
              </MenuItem>
            ))}
          </MenuSection>
          <Separator className={menuStyles.separator} />
          <MenuSection
            selectionMode="single"
            disallowEmptySelection
            selectedKeys={[sort]}
            onSelectionChange={(keys) => {
              const [next] = keys;
              if (next) update(projectId, { sort: /** @type {any} */ (next) });
            }}
          >
            <Header className={styles.heading}>{t('projectView.sortHeading')}</Header>
            {SORT_MODES.map((mode) => (
              <MenuItem
                key={mode}
                id={mode}
                textValue={t(`projectView.sort.${mode}`)}
                className={menuStyles.item}
              >
                {({ isSelected }) => (
                  <>
                    <Check selected={isSelected} />
                    <span className={menuStyles.text}>
                      <Text slot="label">{t(`projectView.sort.${mode}`)}</Text>
                      <Text slot="description" className={menuStyles.description}>
                        {t(`projectView.sortHint.${mode}`)}
                      </Text>
                    </span>
                  </>
                )}
              </MenuItem>
            ))}
          </MenuSection>
          <Separator className={menuStyles.separator} />
          <MenuSection
            selectionMode="multiple"
            selectedKeys={hideDone ? ['hideDone'] : []}
            onSelectionChange={(keys) =>
              update(projectId, { hideDone: /** @type {Set<string>} */ (keys).has('hideDone') })
            }
          >
            <Header className={styles.heading}>{t('projectView.showHeading')}</Header>
            <MenuItem
              id="hideDone"
              textValue={t('projectView.hideDone')}
              className={menuStyles.item}
            >
              {({ isSelected }) => (
                <>
                  <Check selected={isSelected} />
                  <Text slot="label">{t('projectView.hideDone')}</Text>
                </>
              )}
            </MenuItem>
          </MenuSection>
        </Menu>
      </Popover>
    </MenuTrigger>
  );
}

/** Fajfka u vybrané položky; nevybraná drží místo, aby texty byly zarovnané. */
function Check({ selected }) {
  return (
    <span className={styles.check} aria-hidden="true">
      {selected ? <Icon name="check" /> : null}
    </span>
  );
}

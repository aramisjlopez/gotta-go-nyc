import { date } from '../app/format.ts';
import { CREDITS, DATA, isPlain, REPO } from '../app/links.ts';
import { go, link } from '../app/router.ts';
import { clock, file } from '../app/store.ts';
import { t } from '../i18n/index.ts';
import { Icon } from './icons.tsx';

export function About() {
  const m = t().about;
  const list = file.value;
  return (
    <article class="leaf prose">
      <h1 id="about-title" tabIndex={-1}>
        {m.title}
      </h1>
      <p class="prose__lead">{m.lead}</p>

      <h2>{m.checkTitle}</h2>
      {m.check.map((line) => (
        <p key={line}>{line}</p>
      ))}
      {list && <p>{m.fresh(date(list.generated, clock.value))}</p>}

      {list && (
        <>
          <h2>{m.sourcesTitle}</h2>
          <ul class="sources">
            {list.sources.map((source) => (
              <li key={source.id}>
                <a href={source.url} target="_blank" rel="noopener">
                  {source.name}
                </a>
                <span>{date(source.updated, clock.value)}</span>
              </li>
            ))}
          </ul>
        </>
      )}

      <h2>{m.thanksTitle}</h2>
      <dl class="thanks">
        {(Object.keys(CREDITS) as (keyof typeof CREDITS)[]).map((what) => (
          <div key={what}>
            <dt>{m.thanks[what]}</dt>
            {CREDITS[what].map(([name, url]) => (
              <dd key={url}>
                <a href={url} target="_blank" rel="noopener">
                  {name}
                </a>
              </dd>
            ))}
          </div>
        ))}
      </dl>

      <h2>{m.helpTitle}</h2>
      <p>{m.help}</p>
      <div class="leaf__acts">
        <a
          class="btn"
          href={link({ view: 'add', id: null })}
          onClick={(event) => {
            if (!isPlain(event)) return;
            event.preventDefault();
            go({ view: 'add', id: null });
          }}
        >
          <Icon name="map-pin-plus" />
          <span>{m.addOne}</span>
        </a>
        <a class="btn" href={REPO} target="_blank" rel="noopener">
          <Icon name="github-logo" />
          <span>{m.code}</span>
        </a>
        <a class="btn" href={DATA} target="_blank" rel="noopener">
          <Icon name="arrow-square-out" />
          <span>{m.data}</span>
        </a>
      </div>

      <h2>{m.privacyTitle}</h2>
      <ul class="plain">
        {m.privacy.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>

      <h2>{m.cityTitle}</h2>
      <p>{m.city}</p>
    </article>
  );
}

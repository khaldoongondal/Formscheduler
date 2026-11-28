"use client";
import {PublisherCatalog} from "./publisher-catalog";
import brandAssets from "./brand-assets.json";
import { Template } from "./template";
import { useState } from "react";
import { Asset, catalog } from "./asset";
const futurePatterns = new Set(["Rescheduling", "Signature", "FileUpload", "CommandPalette"]);
export function Gallery({ assetBase = "" }: { assetBase?: string } = {}) {
  const [query, setQuery] = useState("");
  return (
    <main className="fb-jardin fb-gallery">
      <header>
        <img className="fb-gallery-lockup" src={assetBase+"assets/formbook-lockup.png"} alt="Formbook"/>
        <h1 className="fb-display">Jardin</h1>
        <p>Formbook component library · Edition 02</p>
        <label>
          Find an asset{" "}
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
      </header>
      <PublisherCatalog assetBase={assetBase}/>
      <details>
        <summary>Brand, artwork and icons</summary>
        <div className="fb-catalog-art">
          {Object.entries(brandAssets).map(([label, src]) => (
            <figure key={label}>
              <img src={assetBase + src} alt={label} loading="lazy" />
              <figcaption>{label}</figcaption>
            </figure>
          ))}
        </div>
      </details>
      {!query && (
        <section>
          <h2>Assembled examples</h2>
          {(["website", "dashboard", "builder", "booking"] as const).map(
            (kind) => (
              <details className="fb-example" key={kind}>
                <summary>{kind}</summary>
                <Template kind={kind} />
              </details>
            ),
          )}
        </section>
      )}
      {Object.entries(catalog).map(([group, assets]) => {
        const names = Object.keys(assets).filter((n) =>
          (group + " " + n).toLowerCase().includes(query.toLowerCase()),
        );
        return (
          names.length > 0 && (
            <section key={group}>
              <h2>{group}</h2>
              <div className="fb-gallery-grid">
                {names.map((name) => (
                  <article key={name} id={name}>
                    <h3>{name.replace(/([a-z])([A-Z])/g, "$1 $2")}</h3>
                    {futurePatterns.has(name) && <p className="fb-availability">Future-use pattern</p>}
                    <Asset name={name} />
                  </article>
                ))}
              </div>
            </section>
          )
        );
      })}
    </main>
  );
}

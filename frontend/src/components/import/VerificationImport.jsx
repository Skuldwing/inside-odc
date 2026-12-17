import { AlertTriangle } from "lucide-react";
import RevueDoublons from "./RevueDoublons";

/*
 * Les deux pièces de la vérification d'une liste avant import, partagées par
 * l'import d'un fichier (Activités) et le traitement des réponses d'un
 * formulaire mis en activité (Formulaires) : la même liste, les mêmes
 * chiffres, les mêmes décisions sur les doublons.
 */

/**
 * « Garder la liste telle quelle. »
 *
 * Aucune règle ne peut savoir si deux « Aissatou Diallo » sont une ou deux
 * personnes. Le responsable qui était en salle, lui, le sait souvent. On lui
 * donne donc le choix — et on lui dit ce qu'il coûte, avant qu'il coche, pas
 * après.
 */
export function ChoixTelleQuelle({ valeur, onChange, unite = "Une ligne du fichier" }) {
  return (
    <label
      className={`flex cursor-pointer items-start gap-3 rounded-xl border px-3 py-2.5 text-xs transition-colors ${
        valeur
          ? "border-amber-300 bg-amber-50"
          : "border-slate-200 bg-slate-50 hover:bg-slate-100"
      }`}
    >
      <input
        type="checkbox"
        checked={valeur}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 h-3.5 w-3.5 flex-shrink-0 accent-amber-600"
      />
      <span className="min-w-0 flex-1">
        <span className="block font-semibold text-slate-800">
          Garder la liste telle quelle
        </span>
        <span className="mt-0.5 block text-slate-600">
          {unite}, une inscription. Aucun rapprochement ne sera
          fait entre deux lignes — utile quand vous savez que deux personnes
          portent vraiment le même nom.
        </span>
        {valeur && (
          <span className="mt-1.5 block text-amber-800">
            L&apos;activité passera <strong>sous réserve</strong> : ce que la
            plateforme aurait rapproché sera consigné, elle portera un badge, et
            un administrateur devra le trancher.
          </span>
        )}
      </span>
    </label>
  );
}

/**
 * Ce que l'import va produire, avant qu'il le produise.
 *
 * Le nombre de lignes ne dit rien d'utile : une liste déjà importée en a
 * autant et n'ajoute personne. Ce sont les trois autres chiffres qui
 * décident, et le premier en particulier — si rien ne s'ajoute, il n'y a rien
 * à importer, et insister ne ferait que créer des fiches en double que
 * quelqu'un devra retirer un mois plus tard, sur le seul nom.
 */
export function ResumeSimulation({
  sim,
  importing,
  onAnnuler,
  onImporter,
  decisions,
  onDecisions,
  telleQuelle,
  recalcul,
  /* Ce que sont les lignes : celles d'un fichier, ou des réponses de
     formulaire. */
  libelleLignes = "lignes dans le fichier",
  /* Comment désigner ce qu'on importe : « ce fichier », « cette liste ». */
  source = "ce fichier",
}) {
  const rien = (sim.nouvelles_inscriptions ?? 0) === 0;
  const dejaLa = sim.deja_inscrites ?? 0;

  const Chiffre = ({ valeur, libelle, fort }) => (
    <div
      className={`rounded-xl border px-3 py-2 ${
        fort ? "border-orange-300 bg-orange-50" : "border-slate-200 bg-white"
      }`}
    >
      <p
        className={`text-xl font-semibold ${fort ? "text-orange-700" : "text-slate-800"}`}
      >
        {valeur}
      </p>
      <p className="text-[11px] leading-tight text-slate-600">{libelle}</p>
    </div>
  );

  return (
    <div className="space-y-3 rounded-xl border border-slate-300 bg-slate-50 p-4">
      <p className="text-sm font-semibold text-slate-800">
        Rien n&apos;a encore été enregistré. Voici ce que {source} ferait :
      </p>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Chiffre valeur={sim.total_lignes} libelle={libelleLignes} />
        <Chiffre
          valeur={sim.nouvelles_inscriptions}
          libelle="inscriptions ajoutées"
          fort
        />
        <Chiffre valeur={dejaLa} libelle="déjà inscrites" />
        {/* La liste n'est plus rapprochée du reste de la base : chaque
            personne qui n'est pas déjà inscrite à l'activité reçoit sa fiche. */}
        <Chiffre valeur={sim.personnes_nouvelles} libelle="fiches créées" />
      </div>

      {rien && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          <AlertTriangle
            className="mt-0.5 h-4 w-4 flex-shrink-0"
            aria-hidden="true"
          />
          <span>
            <strong>Tout le monde est déjà inscrit à cette activité.</strong>{" "}
            Importer n&apos;ajouterait aucun bénéficiaire, mais pourrait créer
            des fiches en double qu&apos;il faudra retirer plus tard. Vérifiez
            que c&apos;est bien la bonne activité.
          </span>
        </div>
      )}

      {dejaLa > 0 && !rien && (
        <p className="text-xs text-slate-600">
          {dejaLa} ligne{dejaLa > 1 ? "s" : ""} de {source}{" "}
          {dejaLa > 1 ? "correspondent" : "correspond"} à quelqu&apos;un de déjà
          inscrit — {dejaLa > 1 ? "elles seront ignorées" : "elle sera ignorée"}
          .
        </p>
      )}

      {/* Les doublons du fichier, groupe par groupe, avec ce qui a servi de
          preuve et la décision à prendre. Chaque changement rejoue la
          simulation : les chiffres ci-dessus restent exacts. */}
      {sim.doublons && (
        <RevueDoublons
          analyse={sim.doublons}
          decisions={decisions}
          onChange={onDecisions}
          lectureSeule={telleQuelle}
          chargement={recalcul}
          lignesAnalysees={sim.total_lignes}
        />
      )}

      {sim.lignes_ignorees_nom_prenom_manquants > 0 && (
        <p className="text-xs text-amber-700">
          {sim.lignes_ignorees_nom_prenom_manquants} ligne(s) vide(s) seront
          ignorées.
        </p>
      )}

      <div className="flex flex-wrap gap-2 pt-1">
        <button
          type="button"
          onClick={onImporter}
          disabled={importing || recalcul}
          className={`text-sm ${rien ? "btn-ghost border border-slate-300" : "btn-primary"} disabled:opacity-50`}
        >
          {importing
            ? "Import en cours…"
            : rien
              ? "Importer quand même"
              : `Importer (${sim.nouvelles_inscriptions} inscription${sim.nouvelles_inscriptions > 1 ? "s" : ""})`}
        </button>
        <button
          type="button"
          onClick={onAnnuler}
          disabled={importing}
          className="btn-ghost border border-slate-300 text-sm disabled:opacity-50"
        >
          Revenir
        </button>
      </div>
    </div>
  );
}

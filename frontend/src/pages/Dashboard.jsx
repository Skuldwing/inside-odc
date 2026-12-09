import { useEffect, useRef, useState } from "react";
import { format } from "date-fns";
import { Link } from "react-router-dom";
import { fr } from "date-fns/locale";
import {
  Calendar,
  Users,
  Building2,
  Clock,
  TrendingUp,
  AlertTriangle,
  MapPin,
  Download,
  FileDown,
  FileText,
  Filter,
  ChevronDown,
  Info,
  X,
  SlidersHorizontal,
} from "lucide-react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  LineChart,
  Line,
  Legend,
} from "recharts";
import {
  MapContainer,
  TileLayer,
  Marker,
  Popup,
  GeoJSON,
} from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import api from "../api";
import { useAuth } from "../auth/useAuth";
import { lireReserve, BadgeReserve } from "../components/Reserve";
import RapportMensuelModal from "./RapportMensuel";

const markerIcon = new L.Icon({
  iconUrl:
    "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png",
  iconRetinaUrl:
    "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png",
  shadowUrl:
    "https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png",
  iconSize: [25, 41],
  iconAnchor: [12, 41],
  popupAnchor: [0, -34],
  shadowSize: [41, 41],
});

export default function Dashboard() {
  const { role, user } = useAuth();
  const isCoach = role === "coach";
  const isPartner = role === "partner";
  const isAdmin = role === "admin";
  const currentYear = new Date().getFullYear();
  const todayLabel = format(new Date(), "dd MMMM yyyy", { locale: fr });

  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [showRapport, setShowRapport] = useState(false);
  const [error, setError] = useState("");
  const [summary, setSummary] = useState(null);
  /* Le travail des coachs : chiffres retenus par modalité, et la réserve
     pour le coach lui-même. */
  const [coachs, setCoachs] = useState(null);
  const [partners, setPartners] = useState([]);
  const [devices, setDevices] = useState([]);
  const [geoPoints, setGeoPoints] = useState([]);
  const [geoBoundary, setGeoBoundary] = useState(null);
  const kpiRef = useRef(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [filters, setFilters] = useState({
    year: currentYear,
    month: "",
    partner_id: "",
    device_id: "",
    gender: "",
    date_from: "",
    date_to: "",
  });


  useEffect(() => {
    Promise.all([api.get("/partners"), api.get("/devices")])
      .then(([p, d]) => {
        setPartners(p.data || []);
        setDevices(d.data || []);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (role === "partner" && user?.partner_id) {
      setFilters((prev) => ({
        ...prev,
        partner_id: String(user.partner_id),
      }));
    }
  }, [role, user]);

  useEffect(() => {
    const params = { year: filters.year };
    if (filters.date_from && filters.date_to) {
      params.from = filters.date_from;
      params.to = filters.date_to;
    } else {
      if (filters.month) params.month = filters.month;
    }
    if (filters.partner_id) params.partner_id = filters.partner_id;
    if (filters.device_id) params.device_id = filters.device_id;
    if (filters.gender) params.gender = filters.gender;

    /* Pour le moment, le partenaire ne voit pas ses coachs : la carte de
       leurs réalisations n'est plus que l'objectif du coach lui-même. */
    if (role === "coach") {
      api.get("/dashboard/coachs", { params })
        .then((res) => setCoachs(res.data))
        .catch(() => setCoachs(null));
    }

    setLoading(true);
    api
      .get("/dashboard/summary", { params })
      .then((res) => {
        setSummary(res.data);
        setError("");
      })
      .catch((err) => {
        const msg =
          err?.response?.data?.error ||
          err?.message ||
          "Erreur lors du chargement";
        setError(msg);
      })
      .finally(() => setLoading(false));
  }, [filters]);

  const yearOptions = [currentYear, currentYear - 1, currentYear - 2];
  const partnerOptions =
    role === "partner" && user?.partner_id
      ? partners.filter((p) => p.id === user.partner_id)
      : partners;

  /* Les filtres actifs sont resumes en pastilles au-dessus du panneau replie :
     on doit pouvoir lire ce qu'on regarde sans deplier quoi que ce soit.
     L'annee n'y figure pas — c'est la portee de base, affichee a part. */
  const activeFilters = [];
  if (filters.month) {
    activeFilters.push({
      key: "month",
      label: "Mois",
      value: format(new Date(2000, Number(filters.month) - 1, 1), "MMMM", { locale: fr }),
    });
  }
  if (filters.partner_id) {
    activeFilters.push({
      key: "partner_id",
      label: "Partenaire",
      value: partnerOptions.find((p) => String(p.id) === String(filters.partner_id))?.name || "—",
    });
  }
  if (filters.device_id) {
    activeFilters.push({
      key: "device_id",
      label: "Dispositif",
      value: devices.find((d) => String(d.id) === String(filters.device_id))?.name || "—",
    });
  }
  if (filters.gender) {
    activeFilters.push({
      key: "gender",
      label: "Genre",
      value: filters.gender === "H" ? "Hommes" : "Femmes",
    });
  }
  if (filters.date_from) {
    activeFilters.push({ key: "date_from", label: "Depuis le", value: filters.date_from });
  }
  if (filters.date_to) {
    activeFilters.push({ key: "date_to", label: "Jusqu'au", value: filters.date_to });
  }

  const clearFilter = (key) => setFilters((prev) => ({ ...prev, [key]: "" }));

  const resetFilters = () =>
    setFilters({
      year: filters.year,
      month: "",
      partner_id: "",
      device_id: "",
      gender: "",
      date_from: "",
      date_to: "",
    });

  const handleExport = async () => {
    try {
      setExporting(true);
      const params = { year: filters.year };
      if (filters.month) params.month = filters.month;
      if (filters.partner_id) params.partner_id = filters.partner_id;
      if (filters.device_id) params.device_id = filters.device_id;
      if (filters.gender) params.gender = filters.gender;

      const res = await api.get("/dashboard/export", {
        params,
        responseType: "blob",
      });
      const blob = new Blob([res.data], { type: "text/csv;charset=utf-8;" });
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = `dashboard_objectifs_${filters.year}.csv`;
      link.click();
    } finally {
      setExporting(false);
    }
  };

  const handleExportPdf = async () => {
    if (!kpiRef.current) return;
    try {
      setExportingPdf(true);
      const [{ default: html2canvas }, { default: jsPDF }] = await Promise.all([
        import("html2canvas"),
        import("jspdf"),
      ]);
      const canvas = await html2canvas(kpiRef.current, {
        scale: 2,
        backgroundColor: "#ffffff",
      });
      const imgData = canvas.toDataURL("image/png");
      const pdf = new jsPDF("p", "mm", "a4");
      const pageWidth = pdf.internal.pageSize.getWidth();
      const imgWidth = pageWidth - 20;
      const imgHeight = (canvas.height * imgWidth) / canvas.width;
      pdf.addImage(imgData, "PNG", 10, 10, imgWidth, imgHeight);
      pdf.save(`dashboard_kpis_${filters.year}.pdf`);
    } finally {
      setExportingPdf(false);
    }
  };

  useEffect(() => {
    const locations = summary?.locations || [];
    if (!locations.length) {
      setGeoPoints([]);
      return;
    }

    let cancelled = false;
    const cacheKey = "odc_location_cache_v1";
    const cached = JSON.parse(localStorage.getItem(cacheKey) || "{}") || {};

    const resolve = async () => {
      const points = [];

      for (const loc of locations) {
        const name = loc.name;
        if (!name) continue;

        const normalized = name
          .toLowerCase()
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "");
        if (normalized === "non renseigne") continue;

        if (cached[name]) {
          points.push({ ...cached[name], name, value: loc.value });
          continue;
        }

        try {
          const res = await fetch(
            `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(
              `${name}, Senegal`
            )}`
          );
          const data = await res.json();
          if (data?.[0]) {
            const point = {
              lat: parseFloat(data[0].lat),
              lng: parseFloat(data[0].lon),
            };
            cached[name] = point;
            points.push({ ...point, name, value: loc.value });
          }
        } catch (_) {
          // ignore geocode failure
        }
      }

      localStorage.setItem(cacheKey, JSON.stringify(cached));
      if (!cancelled) setGeoPoints(points);
    };

    resolve();
    return () => {
      cancelled = true;
    };
  }, [summary]);

  useEffect(() => {
    if (geoBoundary) return;
    const url =
      "https://raw.githubusercontent.com/wmgeolab/geoBoundaries/9469f09/releaseData/gbOpen/SEN/ADM1/geoBoundaries-SEN-ADM1_simplified.geojson";
    fetch(url)
      .then((res) => res.json())
      .then((data) => setGeoBoundary(data))
      .catch(() => {});
  }, [geoBoundary]);

  if (loading && !summary) {
    return <DashboardSkeleton />;
  }

  const totals = summary?.totals || {};

  return (
    <div className="space-y-6">
      {error && (
        <div className="card p-4 border border-red-200 bg-red-50 text-red-700">
          <p className="text-sm font-medium">Erreur dashboard</p>
          <p className="text-sm">{error}</p>
        </div>
      )}

      <section className="relative isolate overflow-hidden rounded-[22px] border border-orange-200/80 bg-gradient-to-r from-white via-orange-50/70 to-amber-50/40 p-5 shadow-sm lg:p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <p className="text-xs uppercase tracking-[0.2em] text-slate-500">
              Pilotage stratégique
            </p>
            <h1 className="mt-1 text-2xl lg:text-3xl font-semibold text-slate-900">
              Centre de pilotage
            </h1>
            <p className="mt-1 text-sm text-slate-500">
              Vue consolidée des activités, objectifs et qualité de données.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="badge border-orange-200 bg-orange-50 text-orange-700">
              <Calendar className="mr-1 h-3.5 w-3.5" />
              {todayLabel}
            </span>
            {isAdmin && (
              <span className="badge border-emerald-200 bg-emerald-50 text-emerald-700">
                <TrendingUp className="mr-1 h-3.5 w-3.5" />
                {totals.partners_active || 0} partenaires actifs
              </span>
            )}
          </div>
        </div>
      </section>

      <section className="card p-4 lg:p-5">
        {/* Le panneau de filtres occupait tout l'espace avant le moindre chiffre.
            Il est desormais replie par defaut ; la ligne de filtres actifs reste
            visible, pour qu'on sache toujours ce qu'on est en train de regarder. */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <button
            type="button"
            onClick={() => setFiltersOpen((v) => !v)}
            aria-expanded={filtersOpen}
            className="inline-flex items-center gap-2 rounded-lg px-2 py-1 text-sm font-semibold text-slate-700 transition hover:bg-slate-100"
          >
            <Filter className="h-4 w-4 text-orange-500" aria-hidden="true" />
            Filtres
            <ChevronDown
              className={`h-4 w-4 text-slate-500 transition-transform ${filtersOpen ? "rotate-180" : ""}`}
              aria-hidden="true"
            />
          </button>

          <span className="badge border-slate-200 bg-slate-100 text-slate-700">
            {filters.year}
          </span>

          {activeFilters.map((f) => (
            <button
              key={f.key}
              type="button"
              onClick={() => clearFilter(f.key)}
              title={`Retirer le filtre « ${f.label} »`}
              className="badge border-orange-200 bg-orange-50 text-orange-700 transition hover:bg-orange-100"
            >
              {f.label} : {f.value}
              <X className="ml-1.5 h-3 w-3" aria-hidden="true" />
            </button>
          ))}

          {activeFilters.length > 0 && (
            <button
              type="button"
              onClick={resetFilters}
              className="text-xs font-medium text-slate-500 underline underline-offset-2 transition hover:text-slate-900"
            >
              Tout réinitialiser
            </button>
          )}

          <div className="ml-auto flex flex-wrap gap-2">
            {isAdmin && (
              <button className="btn-ghost border border-slate-200 bg-white" onClick={handleExport} disabled={exporting}>
                <Download className="w-4 h-4" />
                {exporting ? "Export…" : "Exporter objectifs"}
              </button>
            )}
            <button
              className="btn-ghost border border-slate-200 bg-white"
              onClick={handleExportPdf}
              disabled={exportingPdf}
            >
              <FileDown className="w-4 h-4" />
              {exportingPdf ? "PDF…" : "Exporter KPIs"}
            </button>
            <button className="btn-primary" onClick={() => setShowRapport(true)} disabled={!summary}>
              <FileText className="w-4 h-4" />
              Rapport
            </button>
          </div>
        </div>

        <div
          hidden={!filtersOpen}
          className={`mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 ${isCoach ? "xl:grid-cols-3" : "xl:grid-cols-5"}`}
        >
          <div>
            <label className="text-xs text-slate-500">Année</label>
            <select
              className="select mt-1"
              value={filters.year}
              onChange={(e) =>
                setFilters({ ...filters, year: Number(e.target.value) })
              }
            >
              {yearOptions.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-xs text-slate-500">Mois</label>
            <select
              className="select mt-1"
              value={filters.month}
              onChange={(e) =>
                setFilters({ ...filters, month: e.target.value })
              }
            >
              <option value="">Tous les mois</option>
              {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                <option key={m} value={m}>
                  {format(new Date(2000, m - 1, 1), "MMMM", { locale: fr })}
                </option>
              ))}
            </select>
          </div>
          {!isCoach && (
            <div>
              <label className="text-xs text-slate-500">Partenaire</label>
              <select
                className="select mt-1"
                value={filters.partner_id}
                onChange={(e) =>
                  setFilters({ ...filters, partner_id: e.target.value })
                }
                disabled={isPartner}
              >
                <option value="">Tous</option>
                {partnerOptions.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          {!isCoach && (
            <div>
              <label className="text-xs text-slate-500">Dispositif</label>
              <select
                className="select mt-1"
                value={filters.device_id}
                onChange={(e) =>
                  setFilters({ ...filters, device_id: e.target.value })
                }
              >
                <option value="">Tous</option>
                {devices.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div>
            <label className="text-xs text-slate-500">Genre</label>
            <select
              className="select mt-1"
              value={filters.gender}
              onChange={(e) => setFilters({ ...filters, gender: e.target.value })}
            >
              <option value="">Tous</option>
              <option value="H">Hommes</option>
              <option value="F">Femmes</option>
            </select>
          </div>
          <div>
            <label className="text-xs text-slate-500">Depuis le</label>
            <input
              type="date"
              className="select mt-1"
              value={filters.date_from}
              onChange={(e) => setFilters({ ...filters, date_from: e.target.value, month: "" })}
            />
          </div>
          <div>
            <label className="text-xs text-slate-500">Jusqu'au</label>
            <input
              type="date"
              className="select mt-1"
              value={filters.date_to}
              onChange={(e) => setFilters({ ...filters, date_to: e.target.value, month: "" })}
            />
          </div>
        </div>
      </section>

      <section
        ref={kpiRef}
        className={`grid grid-cols-2 gap-3 sm:gap-4 ${isAdmin ? "md:grid-cols-3 xl:grid-cols-5" : "md:grid-cols-4"}`}
      >
        {/* Ce chiffre est le réalisé de chaque partenaire retenu à son
            objectif. Ce qui a été fait au-delà n'y est pas : il attend en
            réserve sur la fiche du partenaire, jusqu'à ce qu'un administrateur
            l'active. La mention est obligatoire — un total bridé qui ne dirait
            pas qu'il l'est finirait recopié dans un rapport comme s'il était
            complet. */}
        <HeroKpiCard
          label="Bénéficiaires enregistrés"
          value={totals.participants ?? 0}
          icon={Users}
          accent="from-emerald-500 to-emerald-600"
          hint={
            Number(totals.participants_en_reserve || 0) > 0 || Number(totals.participants_reserve_coachs || 0) > 0 ? (
              <>
                Liste nominative importée
                {Number(totals.participants_en_reserve || 0) > 0 && (
                  <span className="mt-1 block text-sky-700">
                    {totals.participants_en_reserve} en réserve, non comptés
                  </span>
                )}
                {Number(totals.participants_reserve_coachs || 0) > 0 && (
                  <span className="mt-1 block text-purple-700">
                    {totals.participants_reserve_coachs} au-delà des objectifs des coachs, non comptés
                  </span>
                )}
              </>
            ) : (
              "Liste nominative importée"
            )
          }
          prominent
        />
        <HeroKpiCard
          label="Bénéficiaires estimés"
          value={totals.participants_estimated ?? 0}
          icon={Users}
          accent="from-teal-400 to-teal-500"
          hint="Enregistrés + effectifs estimés"
        />
        <HeroKpiCard
          label="Activités"
          value={totals.activities ?? 0}
          icon={Calendar}
          accent="from-orange-500 to-orange-600"
          hint="Exécution annuelle"
        />
        {isAdmin && (
          <HeroKpiCard
            label="Partenaires actifs"
            value={totals.partners_active ?? 0}
            icon={Building2}
            accent="from-blue-500 to-blue-600"
            hint="Partenaires engagés"
          />
        )}
        <HeroKpiCard
          label="Heures de formation"
          value={`${totals.hours ?? 0}h`}
          icon={Clock}
          accent="from-indigo-500 to-indigo-600"
          hint="Volume pédagogique"
        />
      </section>

      {/* Dit une fois, à l'endroit où l'écart se verrait.
          Le grand chiffre est plafonné ; les répartitions qui suivent — par
          dispositif, par mois, par genre, par lieu — ne le sont pas, et ne
          peuvent pas l'être : la réserve est une quantité, pas un groupe de
          personnes qu'on saurait retirer d'un graphique. Sans cette phrase,
          leur somme ne tomberait pas sur le total et ça passerait pour une
          panne. */}
      {/* Le chemin d'un chiffre à l'autre : de toutes les inscriptions (la page
          Participants) au grand chiffre du tableau de bord. */}
      {isAdmin && summary?.rapprochement && (
        <RapprochementChiffres r={summary.rapprochement} />
      )}

      {/* La réserve des coachs : retirée de tous les chiffres, y compris des
          répartitions — elle est rattachée à des activités précises. Dite à
          l'administrateur, qui sinon verrait le total baisser sans raison. */}
      {Number(totals.participants_reserve_coachs || 0) > 0 && (
        <div className="flex items-start gap-2 rounded-xl border border-purple-200 bg-purple-50 px-4 py-3 text-sm text-purple-900">
          <Info className="mt-0.5 h-4 w-4 flex-shrink-0 text-purple-600" aria-hidden="true" />
          <p>
            <strong>{totals.participants_reserve_coachs}</strong> participations réalisées par des coachs au-delà
            de leur objectif ne sont comptées nulle part — ni pour le coach, ni pour son partenaire. Le détail
            est sur la fiche de chaque partenaire, coach par coach.
          </p>
        </div>
      )}

      {Number(totals.participants_en_reserve || 0) > 0 && (
        <div className="flex items-start gap-2 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900">
          <Info className="mt-0.5 h-4 w-4 flex-shrink-0 text-sky-600" aria-hidden="true" />
          <p>
            <strong>{totals.participants_en_reserve}</strong> bénéficiaires
            réalisés au-delà des objectifs ne sont pas comptés dans le total
            ci-dessus. Ils attendent sur la fiche de leur partenaire, où un
            administrateur peut les activer. Les répartitions ci-dessous
            portent, elles, sur le réalisé entier
            {totals.participants_reels != null && <> ({totals.participants_reels})</>}.
          </p>
        </div>
      )}

      <section className={`grid grid-cols-1 gap-6 ${isAdmin ? "xl:grid-cols-3" : ""}`}>
        <div className={isAdmin ? "xl:col-span-2" : ""}>
          <TrendsLineChart data={summary?.trends || []} />
        </div>
        {isAdmin && (
          <div className="space-y-6">
            <TopListCard title="Top dispositifs" items={summary?.top?.devices || []} />
            <TopListCard title="Top partenaires" items={summary?.top?.partners || []} />
          </div>
        )}
      </section>

      <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {isCoach ? (
          <ActivityBarChart
            data={summary?.beneficiariesByMode || []}
            title="Bénéficiaires par mode (Ligne / Présentiel)"
          />
        ) : (
          <ActivityBarChart
            data={summary?.beneficiariesByDevice || []}
            title="Bénéficiaires par dispositif"
          />
        )}
        <BeneficiaryPieChart
          data={summary?.gender || []}
          title="Répartition par genre"
        />
      </section>

      {isCoach && <RealisationsCoachsCard data={coachs} pourLeCoach />}

      <section className={`grid grid-cols-1 gap-6 ${!isCoach ? "xl:grid-cols-3" : ""}`}>
        {!isCoach && (
          <div className="xl:col-span-2">
            <BeneficiariesByPartnerTable data={summary?.beneficiariesByPartner || []} />
          </div>
        )}
        <RecentActivitiesCard data={summary?.recentActivities || []} />
      </section>

      <section className={`grid grid-cols-1 gap-6 ${!isCoach ? "xl:grid-cols-3" : "xl:grid-cols-2"}`}>
        {!isCoach && (
          <AlertsCard alerts={summary?.alerts} />
        )}
        <DataQualityCard data={summary?.dataQuality} annee={filters.year} admin={isAdmin} />
        <LocationsMap
          data={summary?.locations || []}
          points={geoPoints}
          geoBoundary={geoBoundary}
        />
      </section>

      {showRapport && (
        <RapportMensuelModal
          summary={summary}
          filters={filters}
          partners={partners}
          devices={devices}
          role={role}
          onClose={() => setShowRapport(false)}
        />
      )}
    </div>
  );
}

/* Partenaire : ce que ses coachs ont réalisé, en chiffres retenus — la part
   qui entre dans l'objectif de chacun —, par modalité. Rien sur le surplus.
   Coach : son objectif, ce qui en est retenu, et sa réserve, qu'il est seul
   (avec les administrateurs) à voir. */
/**
 * D'où viennent les chiffres.
 *
 * La page Participants, le grand chiffre et « enregistrés + estimés » ne
 * comptent pas la même chose, et rien ne permettait de passer de l'un à
 * l'autre : trois chiffres justes passaient pour contradictoires. Le calcul
 * est posé ici, ligne par ligne, et retombe à l'unité.
 */
function RapprochementChiffres({ r }) {
  const n = (v) => Number(v || 0).toLocaleString("fr-FR");
  const lignes = [
    { libelle: "Inscriptions sur toutes les listes, toutes dates, réserve comprise", valeur: r.inscriptions_toutes_periodes, total: true },
    /* Absente d'une réponse plus ancienne du serveur : la ligne n'apparaît pas. */
    ...(r.rejetees != null
      ? [{ libelle: "Activités rejetées, en attente de correction et de validation", valeur: -r.rejetees }]
      : []),
    { libelle: "Activités en dehors de la période affichée", valeur: -r.hors_periode },
    { libelle: "Activités à venir, pas encore réalisées", valeur: -r.a_venir },
    { libelle: "Inscriptions de la période", valeur: r.inscriptions_periode, total: true },
    { libelle: "Au-delà de l'objectif des partenaires (réserve)", valeur: -r.reserve_partenaires },
    { libelle: "Au-delà de l'objectif des coachs (réserve)", valeur: -r.reserve_coachs },
    { libelle: "Bénéficiaires enregistrés — liste nominative", valeur: r.enregistres, total: true, fort: true },
    { libelle: "Effectifs estimés des activités sans liste", valeur: r.sans_liste },
    { libelle: "Bénéficiaires estimés — enregistrés + effectifs estimés", valeur: r.estimes, total: true, fort: true },
  ];
  return (
    <details className="group rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-700">
      <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-2 gap-y-1 marker:hidden">
        <Info className="h-4 w-4 flex-shrink-0 text-orange-500" aria-hidden="true" />
        <span className="font-semibold text-slate-900">D&apos;où viennent ces chiffres ?</span>
        <span className="text-slate-500">
          {n(r.inscriptions_toutes_periodes)} inscriptions sur les listes → {n(r.enregistres)} comptées
          sur la période → {n(r.estimes)} avec les effectifs estimés
        </span>
        <span className="ml-auto text-xs font-medium text-orange-700 group-open:hidden">Voir le détail</span>
      </summary>
      <table className="mt-3 w-full text-sm">
        <tbody>
          {lignes.map((l) => (
            <tr key={l.libelle} className={l.total ? "border-t border-slate-200" : ""}>
              <td className={`py-1.5 pr-3 ${l.total ? "font-medium text-slate-900" : "pl-4 text-slate-600"} ${l.fort ? "font-semibold" : ""}`}>
                {!l.total && (l.valeur < 0 ? "− " : "+ ")}
                {l.libelle}
              </td>
              <td className={`py-1.5 text-right tabular-nums ${l.total ? "font-semibold text-slate-900" : l.valeur < 0 ? "text-rose-700" : "text-emerald-700"}`}>
                {l.total ? n(l.valeur) : `${l.valeur < 0 ? "−" : "+"}${n(Math.abs(l.valeur))}`}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-2 text-xs text-slate-500">
        La page Participants compte chaque ligne de chaque liste, quelle que soit sa date, sauf la réserve
        qu&apos;un administrateur n&apos;a pas libérée et les listes des activités rejetées. Une activité
        rejetée ne compte plus nulle part jusqu&apos;à ce que le partenaire l&apos;ait corrigée et qu&apos;un
        administrateur l&apos;ait validée. Le tableau de bord
        ne compte que la période choisie, et seulement les activités déjà passées ; il retire ce qui dépasse les
        objectifs des partenaires et des coachs. Les effectifs estimés sont ceux saisis à la main pour des
        activités dont la liste n&apos;a pas été importée.
      </p>
    </details>
  );
}

function RealisationsCoachsCard({ data, pourLeCoach }) {
  const coachs = data?.coachs || [];
  if (!coachs.length) return null;
  const avecNonRenseigne = coachs.some((c) => c.non_renseigne > 0);
  const moi = pourLeCoach ? coachs[0] : null;
  const pct = moi && moi.objectif > 0 ? Math.min(100, Math.round((moi.retenu_total / moi.objectif) * 100)) : null;
  return (
    <section className="card-solid space-y-4 p-5" aria-labelledby="titre-coachs">
      <div>
        <h2 id="titre-coachs" className="text-lg font-semibold text-slate-900">
          {pourLeCoach ? "Mon objectif" : "Réalisations de vos coachs"}
        </h2>
        <p className="text-xs text-slate-500">
          {pourLeCoach
            ? "Ce qui est retenu dans votre objectif, par modalité, sur la période choisie."
            : "Participations retenues dans l'objectif de chaque coach, par modalité, sur la période choisie."}
        </p>
      </div>

      {moi && (
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-slate-100 p-3">
            <p className="text-xs text-slate-500">Retenu dans l&apos;objectif</p>
            <p className="text-2xl font-semibold text-slate-900">
              {moi.retenu_total}
              {moi.objectif > 0 && <span className="text-sm font-normal text-slate-500"> / {moi.objectif}</span>}
            </p>
            {pct != null && (
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100">
                <div className="h-full rounded-full bg-orange-500" style={{ width: `${pct}%` }} />
              </div>
            )}
          </div>
          <div className="rounded-xl border border-purple-100 bg-purple-50/60 p-3">
            <p className="text-xs text-purple-700">En réserve</p>
            <p className="text-2xl font-semibold text-purple-900">{moi.reserve_totale}</p>
            <p className="text-xs text-purple-700">
              {moi.reserve_totale > 0
                ? "Au-delà de votre objectif : visible de vous et des administrateurs seulement, non compté."
                : "Rien au-delà de votre objectif."}
            </p>
          </div>
          <div className="rounded-xl border border-slate-100 p-3">
            <p className="text-xs text-slate-500">Sur la période</p>
            <p className="text-2xl font-semibold text-slate-900">{moi.total}</p>
            {moi.reserve_periode > 0 && (
              <p className="text-xs text-purple-700">+ {moi.reserve_periode} en réserve</p>
            )}
          </div>
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="table text-sm">
          <thead className="table-head">
            <tr>
              {!pourLeCoach && <th className="px-3 py-2">Coach</th>}
              <th className="px-3 py-2 text-right">En ligne</th>
              <th className="px-3 py-2 text-right">Dakar</th>
              <th className="px-3 py-2 text-right">Région</th>
              {avecNonRenseigne && <th className="px-3 py-2 text-right">Lieu non renseigné</th>}
              <th className="px-3 py-2 text-right">Total</th>
            </tr>
          </thead>
          <tbody>
            {coachs.map((c) => (
              <tr key={c.id} className="table-row">
                {!pourLeCoach && <td className="px-3 py-2 font-medium text-slate-800">{c.nom}</td>}
                <td className="px-3 py-2 text-right tabular-nums">{c.en_ligne}</td>
                <td className="px-3 py-2 text-right tabular-nums">{c.dakar}</td>
                <td className="px-3 py-2 text-right tabular-nums">{c.region}</td>
                {avecNonRenseigne && <td className="px-3 py-2 text-right tabular-nums">{c.non_renseigne}</td>}
                <td className="px-3 py-2 text-right font-semibold tabular-nums">{c.total}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function DashboardSkeleton() {
  return (
    <div className="space-y-6">
      <div className="h-28 rounded-2xl bg-white/80 shadow-sm animate-pulse" />
      <div className="h-40 rounded-2xl bg-white/80 shadow-sm animate-pulse" />
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="h-32 rounded-2xl bg-white/80 shadow-sm animate-pulse" />
        ))}
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="h-80 rounded-2xl bg-white/80 shadow-sm animate-pulse" />
        <div className="h-80 rounded-2xl bg-white/80 shadow-sm animate-pulse" />
      </div>
    </div>
  );
}

function HeroKpiCard({ label, value, icon: Icon, accent, hint, prominent = false }) {
  return (
    <div
      className={
        prominent
          ? "relative overflow-hidden rounded-2xl border border-slate-200 bg-white p-6 shadow-md shadow-slate-300/40"
          : "relative overflow-hidden rounded-2xl border border-slate-200/80 bg-white/95 p-6 shadow-sm shadow-slate-300/40"
      }
    >
      <div className="absolute -top-10 -right-10 h-28 w-28 rounded-full bg-slate-100/70" />
      <div className="relative flex items-start justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-slate-500">{label}</p>
          <p className="mt-2 text-3xl font-semibold text-slate-900">{value}</p>
          <p className="mt-1 text-xs text-slate-500">{hint}</p>
        </div>
        <div
          className={`flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br text-white ${accent}`}
        >
          <Icon className="h-5 w-5" />
        </div>
      </div>
    </div>
  );
}

function TrendsLineChart({ data }) {
  const formatted = data.map((d) => ({
    ...d,
    monthLabel: d.month
      ? format(new Date(`${d.month}-01`), "MMM", { locale: fr })
      : "-",
  }));

  return (
    <div className="card p-6">
      <h3 className="font-semibold mb-4 text-slate-900">Tendances mensuelles</h3>
      {formatted.length === 0 ? (
        <ChartEmpty />
      ) : (
        <ResponsiveContainer width="100%" height={280}>
          <LineChart data={formatted}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
            <XAxis dataKey="monthLabel" />
            <YAxis />
            <Tooltip />
            <Legend />
            <Line
              type="monotone"
              dataKey="activities"
              stroke="#FF7900"
              strokeWidth={2.5}
              name="Activités"
              dot={false}
            />
            <Line
              type="monotone"
              dataKey="beneficiaries"
              stroke="#10b981"
              strokeWidth={2.5}
              name="Bénéficiaires"
              dot={false}
            />
          </LineChart>
        </ResponsiveContainer>
      )}
    </div>
  );
}

function TopListCard({ title, items }) {
  return (
    <div className="card p-5">
      <h3 className="font-semibold text-slate-900">{title}</h3>
      {items.length === 0 ? (
        <p className="mt-3 text-sm text-slate-500">Aucune donnée</p>
      ) : (
        <div className="mt-4 space-y-2.5">
          {items.map((item, idx) => (
            <div
              key={`${item.name}-${idx}`}
              className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2"
            >
              <span className="text-slate-700">{item.name}</span>
              <span className="font-semibold text-slate-900">{item.value}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function BeneficiariesByPartnerTable({ data }) {
  return (
    <div className="card p-6">
      <h3 className="font-semibold text-slate-900">Objectifs par partenaire</h3>
      {/* Dit une fois, en haut, plutôt que répété sur chaque ligne. Sans cette
          phrase un « 400 / 400 » se lit comme un objectif tout juste atteint,
          alors qu'il peut cacher cinq fois le travail. */}
      <p className="text-xs text-slate-500 mt-1 mb-4">
        Le réalisé est retenu à l'objectif. Ce qui a été fait au-delà attend en
        réserve sur la fiche du partenaire, où un administrateur peut l'activer.
      </p>
      <div className="overflow-x-auto">
        <table className="table border-separate border-spacing-y-2 w-full">
          <thead className="table-head">
            <tr>
              <th className="text-left p-4">Partenaire</th>
              <th className="text-right p-4">Réalisé</th>
              <th className="text-right p-4">Objectif</th>
            </tr>
          </thead>
          <tbody>
            {data.map((row) => {
              /* Le réalisé est retenu à l'objectif du partenaire, et ce qu'il a
                 fait au-delà attend en réserve sur sa fiche — un administrateur
                 l'y active quand il en a besoin. Le calcul vient du serveur :
                 cette table, la carte du partenaire et sa fiche doivent donner
                 le même chiffre. */
              const reserve = lireReserve(row.reserve, {
                objectif: row.objective,
                realise: row.value,
              });
              const percent = reserve.pourcentage;
              return (
                <tr key={row.name} className="table-row">
                  <td className="p-4 font-medium break-words">
                    {row.name}
                    {/* Le travail des coachs rattachés est compris dans le
                        réalisé ; on dit lequel, à part. */}
                    {Number(row.value_coachs || 0) > 0 && (
                      <span className="block text-xs font-normal text-purple-700">
                        dont {row.value_coachs} par ses coachs · {Number(row.value) - Number(row.value_coachs)} en direct
                      </span>
                    )}
                    <BadgeReserve reserve={reserve} className="mt-1" />
                  </td>
                  <td className="p-4 text-right">
                    <div className="flex items-center justify-end gap-3">
                      <span
                        title={
                          reserve.plafonne
                            ? `${reserve.brut} participations réalisées, retenues à l'objectif de ${reserve.objectif}.`
                            : undefined
                        }
                      >
                        {reserve.retenu}
                      </span>
                      <div className="relative w-9 h-9">
                        <svg
                          viewBox="0 0 36 36"
                          className="w-9 h-9 -rotate-90"
                          aria-hidden="true"
                        >
                          <circle
                            cx="18"
                            cy="18"
                            r="16"
                            fill="none"
                            stroke="rgb(241 245 249)"
                            strokeWidth="4"
                          />
                          <circle
                            cx="18"
                            cy="18"
                            r="16"
                            fill="none"
                            stroke="rgb(249 115 22)"
                            strokeWidth="4"
                            strokeLinecap="round"
                            strokeDasharray="100"
                            strokeDashoffset={100 - Math.min(100, percent)}
                          />
                        </svg>
                        <span className="absolute inset-0 flex items-center justify-center text-xs font-semibold text-slate-700">
                          {percent}%
                        </span>
                      </div>
                    </div>
                  </td>
                  <td className="p-4 text-right">{row.objective}</td>
                </tr>
              );
            })}
            {data.length === 0 && (
              <tr>
                <td colSpan={3} className="text-center p-6 text-slate-500">
                  Aucun partenaire enregistré
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* Une carte de graphique vide reservait 280 px pour afficher « Aucune donnée ».
   Elle se retracte desormais a la hauteur de son message : sur mobile, le
   tableau de bord passait de 5,6 ecrans de defilement a nettement moins. */
function ChartEmpty({ label = "Aucune donnée sur cette période" }) {
  return (
    <div className="flex items-center gap-2 rounded-xl border border-dashed border-slate-200 px-4 py-5 text-sm text-slate-500">
      <Info className="h-4 w-4 flex-shrink-0 text-slate-400" aria-hidden="true" />
      {label}
    </div>
  );
}

function ActivityBarChart({ data, title }) {
  return (
    <div className="card p-6">
      <h3 className="font-semibold mb-4 text-slate-900">{title}</h3>
      {data.every((d) => d.value === 0) ? (
        <ChartEmpty />
      ) : (
        <ResponsiveContainer width="100%" height={280}>
          <BarChart data={data} margin={{ top: 10, right: 10, left: 0, bottom: 40 }}>
            <CartesianGrid strokeDasharray="3 3" />
            <XAxis dataKey="name" interval={0} angle={-25} textAnchor="end" height={60} />
            <YAxis />
            <Tooltip />
            <Bar dataKey="value" radius={[8, 8, 0, 0]}>
              {data.map((d, i) => (
                <Cell key={i} fill={d.color} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      )}
    </div>
  );
}

function BeneficiaryPieChart({ data, title }) {
  return (
    <div className="card p-6">
      <h3 className="font-semibold mb-4 text-slate-900">{title}</h3>
      {data.every((d) => d.value === 0) ? (
        <ChartEmpty />
      ) : (
        <ResponsiveContainer width="100%" height={280}>
          <PieChart>
            <Pie data={data} dataKey="value" nameKey="name" innerRadius={64} outerRadius={96}>
              {data.map((d, i) => (
                <Cell key={i} fill={d.color} />
              ))}
            </Pie>
            <Tooltip />
          </PieChart>
        </ResponsiveContainer>
      )}
    </div>
  );
}

function RecentActivitiesCard({ data }) {
  return (
    <div className="card p-6">
      <h3 className="flex items-center gap-2 font-semibold text-slate-900">
        <TrendingUp className="w-5 h-5 text-orange-500" />
        Activités récentes
      </h3>
      <div className="mt-3 space-y-2">
        {data.map((activity) => (
          <div
            key={activity.id}
            className="flex items-center justify-between p-3 bg-slate-50 rounded-xl"
          >
            <div>
              <p className="font-medium text-slate-900">{activity.title}</p>
              <p className="text-sm text-slate-500">
                {activity.partner_name || activity.partner || "-"}
              </p>
            </div>
            <span className="badge bg-orange-100 border-orange-200 text-orange-700">
              {activity.activity_date
                ? format(new Date(activity.activity_date), "dd MMM", { locale: fr })
                : "-"}
            </span>
          </div>
        ))}
        {data.length === 0 && (
          <p className="py-8 text-center text-sm text-slate-500">Aucune activité sur la période sélectionnée</p>
        )}
      </div>
    </div>
  );
}

function AlertsCard({ alerts }) {
  const partners = alerts?.partners || [];
  const devices = alerts?.devices || [];

  return (
    <div className="card p-6">
      <h3 className="font-semibold mb-4 text-slate-900 flex items-center gap-2">
        <AlertTriangle className="w-5 h-5 text-orange-500" />
        Alertes
      </h3>
      <div className="space-y-4">
        <div>
          <p className="text-xs text-slate-500 mb-2">Partenaires sous 50% d'objectif</p>
          {partners.length === 0 ? (
            <p className="text-slate-500 text-sm">Aucune alerte</p>
          ) : (
            partners.map((p, idx) => (
              <div
                key={`${p.name}-${idx}`}
                className="flex items-center justify-between text-sm py-1"
              >
                <span>{p.name}</span>
                <span className="text-orange-600 font-semibold">{p.percent}%</span>
              </div>
            ))
          )}
        </div>
        <div>
          <p className="text-xs text-slate-500 mb-2">Dispositifs sans activité récente (60j)</p>
          {devices.length === 0 ? (
            <p className="text-slate-500 text-sm">Aucune alerte</p>
          ) : (
            devices.map((d, idx) => (
              <div
                key={`${d.name}-${idx}`}
                className="flex items-center justify-between text-sm py-1"
              >
                <span>{d.name}</span>
                <span className="text-slate-500">
                  {d.last_activity ? format(new Date(d.last_activity), "dd/MM/yyyy") : "-"}
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

/* Un pourcentage qu'on ne peut pas ouvrir ne sert à rien : « 23 %
   d'activités sans partenaire » sans moyen de savoir lesquelles. Les lignes
   qui portent sur des activités mènent à leur liste, déjà filtrée. */
function DataQualityCard({ data, annee, admin }) {
  const dq = data || {};
  const suffixeAnnee = annee ? `&annee=${annee}` : "";
  const rows = [
    { label: "Contacts manquants", value: dq.missing_contact_pct || 0 },
    { label: "Genre manquant", value: dq.missing_gender_pct || 0 },
    {
      label: "Activités sans dispositif",
      value: dq.activities_missing_device_pct || 0,
      nombre: dq.activities_missing_device,
      lien: `/activities?dispositif=aucun${suffixeAnnee}`,
    },
    {
      label: "Activités sans partenaire",
      value: dq.activities_missing_partner_pct || 0,
      nombre: dq.activities_missing_partner,
      /* Le filtre par partenaire est réservé aux administrateurs. */
      lien: admin ? `/activities?partenaire=aucun${suffixeAnnee}` : null,
    },
  ];

  return (
    <div className="card p-6">
      <h3 className="font-semibold mb-4 text-slate-900">Qualité des données</h3>
      <div className="space-y-3 text-sm">
        {rows.map((row) => (
          <div key={row.label}>
            <div className="mb-1 flex items-center justify-between gap-2">
              <span>{row.label}</span>
              <span className="flex items-center gap-2">
                {row.lien && Number(row.nombre) > 0 && (
                  <Link
                    to={row.lien}
                    className="text-xs font-medium text-orange-700 hover:underline"
                    title="Voir ces activités dans la liste"
                  >
                    {row.nombre} activité{row.nombre > 1 ? "s" : ""} · voir
                  </Link>
                )}
                <span className="font-semibold text-slate-900">{row.value}%</span>
              </span>
            </div>
            <div className="h-2 rounded-full bg-slate-100">
              <div
                className="h-2 rounded-full bg-gradient-to-r from-orange-400 to-orange-500"
                style={{ width: `${Math.max(4, Math.min(100, row.value))}%` }}
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function LocationsMap({ data, points, geoBoundary }) {
  const SENEGAL_CENTER = [14.4974, -14.4524];
  const SENEGAL_BOUNDS = [
    [12.3, -17.6],
    [16.9, -11.3],
  ];
  const center = points[0] ? [points[0].lat, points[0].lng] : SENEGAL_CENTER;

  return (
    <div className="card p-6">
      <h3 className="font-semibold mb-4 text-slate-900 flex items-center gap-2">
        <MapPin className="w-5 h-5 text-orange-500" />
        Carte des lieux
      </h3>
      <div className="h-72 w-full overflow-hidden rounded-xl border border-slate-200">
        <MapContainer
          center={center}
          zoom={points.length ? 6 : 6}
          className="h-full w-full"
          scrollWheelZoom={false}
          maxBounds={SENEGAL_BOUNDS}
          maxBoundsViscosity={1.0}
          minZoom={6}
          maxZoom={10}
        >
          <TileLayer
            attribution="&copy; OpenStreetMap contributors"
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          />
          {points.length === 0 && geoBoundary && (
            <GeoJSON
              data={geoBoundary}
              style={{
                color: "#FF7900",
                weight: 1,
                fillColor: "#FED3AC",
                fillOpacity: 0.25,
              }}
            />
          )}
          {points.length > 0 && geoBoundary && (
            <GeoJSON
              data={geoBoundary}
              style={{
                color: "#E11D48",
                weight: 1,
                fillColor: "#FFE4E6",
                fillOpacity: 0.2,
              }}
            />
          )}
          {points.map((p, idx) => (
            <Marker key={`${p.name}-${idx}`} position={[p.lat, p.lng]} icon={markerIcon}>
              <Popup>
                <div className="text-sm">
                  <p className="font-semibold">{p.name}</p>
                  <p>{p.value} bénéficiaires</p>
                </div>
              </Popup>
            </Marker>
          ))}
        </MapContainer>
      </div>
      <p className="text-xs text-slate-500 mt-2">
        Limites administratives : geoBoundaries (source ouverte).
      </p>
      {data.length === 0 && <p className="text-slate-500 mt-3">Aucune donnée</p>}
      {data.length > 0 && points.length === 0 && (
        <p className="text-slate-500 mt-3">Coordonnées en cours de récupération...</p>
      )}
    </div>
  );
}

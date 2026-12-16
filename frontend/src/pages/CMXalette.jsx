import { useEffect, useMemo, useState } from "react";
import {
  addDays,
  addWeeks,
  format,
  isSameDay,
  isSameMonth,
  isToday,
  startOfWeek,
  subWeeks,
} from "date-fns";
import { fr } from "date-fns/locale";
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Circle,
  Clock3,
  Eye,
  ExternalLink,
  FileText,
  Instagram,
  Linkedin,
  Download,
  Loader2,
  Heart,
  MessageCircle,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
  UsersRound,
  X,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import api from "../api";

const STORAGE_KEY = "inside-odc:xalette-editorial-v1";
const PLATFORM_COLORS = {
  Instagram: "border-pink-200 bg-pink-50 text-pink-700",
  Facebook: "border-blue-200 bg-blue-50 text-blue-700",
  LinkedIn: "border-sky-200 bg-sky-50 text-sky-700",
  TikTok: "border-slate-300 bg-slate-100 text-slate-800",
  YouTube: "border-red-200 bg-red-50 text-red-700",
  Autre: "border-violet-200 bg-violet-50 text-violet-700",
};
const STATUS_OPTIONS = ["À préparer", "En validation", "Validée", "Publiée"];
const ARCHIVE_FOLDER_ICONS = ["🎀", "🌸", "🎓", "💻", "🎉", "📸", "🎨", "💖", "🚀", "🤝", "🪄", "🎂"];
const CONTENT_COLORS = {
  Image: "border-teal-200 bg-teal-100 text-teal-900",
  Vidéo: "border-amber-200 bg-amber-100 text-amber-900",
  Visuel: "border-orange-200 bg-orange-100 text-orange-900",
  Carrousel: "border-violet-200 bg-violet-100 text-violet-900",
  Story: "border-rose-200 bg-rose-100 text-rose-900",
  Autre: "border-slate-200 bg-slate-100 text-slate-800",
};

const STARTER_TASKS = [
  "Rassembler les idées et actualités de la semaine",
  "Préparer les textes et les visuels des publications",
  "Envoyer les contenus en validation",
  "Programmer les publications validées",
  "Relever les résultats de la semaine",
];
const DEFAULT_NETWORKS = ["Instagram", "Facebook", "LinkedIn", "TikTok", "YouTube"];
const MONTH_THEMES = [
  { panel: "bg-slate-50", border: "border-slate-200", accent: "text-slate-700", button: "bg-slate-600 hover:bg-slate-700", selected: "bg-slate-500", soft: "hover:bg-slate-100", halo: "bg-slate-200/50" },
  { panel: "bg-orange-50", border: "border-orange-200", accent: "text-orange-700", button: "bg-orange-600 hover:bg-orange-700", selected: "bg-orange-500", soft: "hover:bg-orange-100", halo: "bg-orange-200/50" },
  { panel: "bg-emerald-50", border: "border-emerald-200", accent: "text-emerald-700", button: "bg-emerald-600 hover:bg-emerald-700", selected: "bg-emerald-500", soft: "hover:bg-emerald-100", halo: "bg-emerald-200/50" },
  { panel: "bg-green-50", border: "border-green-200", accent: "text-green-700", button: "bg-green-600 hover:bg-green-700", selected: "bg-green-500", soft: "hover:bg-green-100", halo: "bg-green-200/50" },
  { panel: "bg-red-50", border: "border-red-200", accent: "text-red-700", button: "bg-red-600 hover:bg-red-700", selected: "bg-red-500", soft: "hover:bg-red-100", halo: "bg-red-200/50" },
  { panel: "bg-violet-50", border: "border-violet-200", accent: "text-violet-700", button: "bg-violet-600 hover:bg-violet-700", selected: "bg-violet-500", soft: "hover:bg-violet-100", halo: "bg-violet-200/50" },
  { panel: "bg-cyan-50", border: "border-cyan-200", accent: "text-cyan-700", button: "bg-cyan-600 hover:bg-cyan-700", selected: "bg-cyan-500", soft: "hover:bg-cyan-100", halo: "bg-cyan-200/50" },
  { panel: "bg-violet-50", border: "border-violet-200", accent: "text-violet-700", button: "bg-violet-600 hover:bg-violet-700", selected: "bg-violet-500", soft: "hover:bg-violet-100", halo: "bg-violet-200/50" },
  { panel: "bg-amber-50", border: "border-amber-200", accent: "text-amber-800", button: "bg-amber-600 hover:bg-amber-700", selected: "bg-amber-500", soft: "hover:bg-amber-100", halo: "bg-amber-200/50" },
  { panel: "bg-rose-50", border: "border-rose-200", accent: "text-rose-700", button: "bg-rose-600 hover:bg-rose-700", selected: "bg-rose-500", soft: "hover:bg-rose-100", halo: "bg-rose-200/50" },
  { panel: "bg-indigo-50", border: "border-indigo-200", accent: "text-indigo-700", button: "bg-indigo-600 hover:bg-indigo-700", selected: "bg-indigo-500", soft: "hover:bg-indigo-100", halo: "bg-indigo-200/50" },
  { panel: "bg-fuchsia-50", border: "border-fuchsia-200", accent: "text-fuchsia-700", button: "bg-fuchsia-600 hover:bg-fuchsia-700", selected: "bg-fuchsia-500", soft: "hover:bg-fuchsia-100", halo: "bg-fuchsia-200/50" },
];
const WEEK_MOODS = [
  { emoji: "😄", label: "Au top" }, { emoji: "🙂", label: "Bien" }, { emoji: "😐", label: "Moyen" },
  { emoji: "😕", label: "À améliorer" }, { emoji: "😣", label: "Difficile" },
];
const DEMO_MONTHS = ["Juin", "Juil.", "Août", "Sept.", "Oct.", "Nov."];
const DEMO_NETWORK_STATS = [
  {
    name: "Instagram", color: "#d9468f", followers: 12480, impressions: 84200, mentions: 38, likes: 2940, engagementRate: 4.8,
    trend: { publications: [10, 12, 11, 14, 13, 12], followers: [10200, 10550, 10900, 11300, 11800, 12480], impressions: [52000, 59000, 62000, 70000, 76500, 84200], mentions: [22, 25, 29, 31, 34, 38], likes: [1900, 2100, 2230, 2500, 2700, 2940] },
  },
  {
    name: "Facebook", color: "#1877f2", followers: 7860, impressions: 42100, mentions: 24, likes: 1420, engagementRate: 3.2,
    trend: { publications: [11, 12, 14, 12, 15, 13], followers: [7100, 7200, 7300, 7450, 7600, 7860], impressions: [28000, 30000, 33000, 35500, 39000, 42100], mentions: [14, 16, 17, 20, 21, 24], likes: [980, 1050, 1130, 1220, 1310, 1420] },
  },
  {
    name: "LinkedIn", color: "#0a66c2", followers: 3220, impressions: 18600, mentions: 12, likes: 780, engagementRate: 5.1,
    trend: { publications: [6, 7, 7, 9, 8, 8], followers: [2600, 2700, 2820, 2930, 3050, 3220], impressions: [9800, 11200, 12500, 14100, 16200, 18600], mentions: [5, 6, 8, 9, 10, 12], likes: [390, 460, 520, 600, 690, 780] },
  },
  {
    name: "TikTok", color: "#161616", followers: 5430, impressions: 91400, mentions: 65, likes: 5900, engagementRate: 7.4,
    trend: { publications: [8, 9, 10, 11, 12, 11], followers: [3200, 3550, 3900, 4320, 4810, 5430], impressions: [42000, 51000, 60500, 70000, 81000, 91400], mentions: [28, 34, 41, 49, 57, 65], likes: [2700, 3200, 3900, 4550, 5200, 5900] },
  },
  {
    name: "YouTube", color: "#dc2626", followers: 1280, impressions: 26900, mentions: 8, likes: 620, engagementRate: 4.2,
    trend: { publications: [3, 3, 4, 4, 5, 4], followers: [920, 970, 1030, 1080, 1160, 1280], impressions: [14000, 16200, 17900, 20500, 23800, 26900], mentions: [3, 4, 4, 5, 7, 8], likes: [310, 360, 410, 470, 540, 620] },
  },
];
const DEMO_METRICS = [
  { key: "publications", label: "Publications", color: "#f97316" },
  { key: "followers", label: "Abonnés", color: "#f97316" },
  { key: "impressions", label: "Impressions / vues", color: "#8b5cf6" },
  { key: "mentions", label: "Mentions", color: "#0ea5e9" },
  { key: "likes", label: "Likes", color: "#ec4899" },
];
const DEMO_MONTHLY_OBJECTIVES = [
  { name: "Instagram", objectives: [{ label: "Publications", current: 12, target: 16 }, { label: "Nouveaux abonnés", current: 680, target: 800 }, { label: "Impressions", current: 84200, target: 80000 }] },
  { name: "Facebook", objectives: [{ label: "Publications", current: 13, target: 16 }, { label: "Nouveaux abonnés", current: 250, target: 600 }, { label: "Impressions", current: 42100, target: 50000 }] },
  { name: "LinkedIn", objectives: [{ label: "Publications", current: 8, target: 8 }, { label: "Nouveaux abonnés", current: 170, target: 300 }, { label: "Impressions", current: 18600, target: 20000 }] },
  { name: "TikTok", objectives: [{ label: "Publications", current: 11, target: 12 }, { label: "Nouveaux abonnés", current: 620, target: 500 }, { label: "Vues", current: 91400, target: 70000 }] },
  { name: "YouTube", objectives: [{ label: "Publications", current: 4, target: 4 }, { label: "Nouveaux abonnés", current: 120, target: 150 }, { label: "Vues", current: 26900, target: 30000 }] },
];

function ProgressionObjectif({ label, current, target }) {
  const percent = target > 0 ? Math.round((current / target) * 100) : 0;
  const atteint = percent >= 100;
  const enCours = percent >= 50 && !atteint;
  const state = atteint
    ? { label: "Objectif atteint", color: "text-emerald-700", bar: "bg-emerald-500", pill: "bg-emerald-50" }
    : enCours
      ? { label: "En cours", color: "text-amber-700", bar: "bg-amber-400", pill: "bg-amber-50" }
      : { label: "Non atteint", color: "text-red-700", bar: "bg-red-500", pill: "bg-red-50" };
  return (
    <div>
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="font-semibold text-slate-600">{label}</span>
        <span className="font-bold text-slate-800">{Number(current).toLocaleString("fr-FR")} / {Number(target).toLocaleString("fr-FR")}</span>
      </div>
      <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-100"><div className={`h-full rounded-full transition-all ${state.bar}`} style={{ width: `${Math.min(percent, 100)}%` }} /></div>
      <div className="mt-1 flex items-center justify-between gap-2"><span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${state.color} ${state.pill}`}>{state.label}</span><span className="text-[10px] font-semibold text-slate-400">{percent}%</span></div>
    </div>
  );
}

const emptyNetwork = (name = "") => ({
  id: "",
  name,
  accountName: "",
  link: "",
  followers: "",
  engagementRate: "",
  commitments: "",
});

function readSaved() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
    return {
      posts: Array.isArray(saved?.posts) ? saved.posts : [],
      tasks: Array.isArray(saved?.tasks)
        ? saved.tasks
        : STARTER_TASKS.map((label, index) => ({ id: `starter-${index}`, label, done: false })),
      networks: Array.isArray(saved?.networks)
        ? saved.networks
        : DEFAULT_NETWORKS.map((name, index) => ({ ...emptyNetwork(name), id: `network-${index}` })),
      moods: saved?.moods && typeof saved.moods === "object" ? saved.moods : {},
    };
  } catch {
    return {
      posts: [],
      tasks: STARTER_TASKS.map((label, index) => ({ id: `starter-${index}`, label, done: false })),
      networks: DEFAULT_NETWORKS.map((name, index) => ({ ...emptyNetwork(name), id: `network-${index}` })),
      moods: {},
    };
  }
}

const dateInputValue = (date) => format(date, "yyyy-MM-dd");
const formatFileSize = (size) => {
  const bytes = Number(size) || 0;
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} Ko` : `${(bytes / (1024 * 1024)).toFixed(1)} Mo`;
};
const archiveApiError = (error, fallback) => error?.response?.data?.error === "Route introuvable"
  ? "Les routes de l’archive ne sont pas encore disponibles sur le serveur. Redéployez le backend pour activer les dossiers d’événements."
  : error?.response?.data?.error || fallback;

export default function CMXalette() {
  const [saved, setSaved] = useState(readSaved);
  const [weekDate, setWeekDate] = useState(() => new Date());
  const [modalOpen, setModalOpen] = useState(false);
  const [editingPostId, setEditingPostId] = useState(null);
  const [activeSection, setActiveSection] = useState("home");
  const [spaceEntered, setSpaceEntered] = useState(false);
  const [ideas, setIdeas] = useState(() => { try { return JSON.parse(localStorage.getItem("inside-odc:xalette-ideas-v1") || "[]"); } catch { return []; } });
  const [ideaDraft, setIdeaDraft] = useState("");
  const [checklistWeek, setChecklistWeek] = useState(() => startOfWeek(new Date(), { weekStartsOn: 1 }));
  const [weeklyTasks, setWeeklyTasks] = useState(() => {
    try {
      const stored = JSON.parse(localStorage.getItem("inside-odc:xalette-weekly-tasks-v1") || "{}");
      const key = format(startOfWeek(new Date(), { weekStartsOn: 1 }), "yyyy-MM-dd");
      if (!stored[key]) stored[key] = readSaved().tasks;
      return stored;
    } catch { return {}; }
  });
  const [editingTaskId, setEditingTaskId] = useState(null);
  const [editTaskDraft, setEditTaskDraft] = useState("");
  const [motivationIndex, setMotivationIndex] = useState(0);
  const [demoNetworkName, setDemoNetworkName] = useState("Instagram");
  const [demoMetricKey, setDemoMetricKey] = useState("impressions");
  const [networkModalOpen, setNetworkModalOpen] = useState(false);
  const [networkDraft, setNetworkDraft] = useState(emptyNetwork());
  const [presentations, setPresentations] = useState([]);
  const [contentAssets, setContentAssets] = useState([]);
  const [contentFile, setContentFile] = useState(null);
  const [contentTitle, setContentTitle] = useState("");
  const [contentsLoading, setContentsLoading] = useState(true);
  const [contentsError, setContentsError] = useState("");
  const [uploadingContent, setUploadingContent] = useState(false);
  const [archiveFolders, setArchiveFolders] = useState([]);
  const [archiveFolderId, setArchiveFolderId] = useState(null);
  const [archiveItems, setArchiveItems] = useState([]);
  const [archiveLoading, setArchiveLoading] = useState(false);
  const [archiveError, setArchiveError] = useState("");
  const [archiveTitle, setArchiveTitle] = useState("");
  const [archiveBody, setArchiveBody] = useState("");
  const [archiveFiles, setArchiveFiles] = useState([]);
  const [archivePreviews, setArchivePreviews] = useState({});
  const [previewArchiveItem, setPreviewArchiveItem] = useState(null);
  const [archiveSearch, setArchiveSearch] = useState("");
  const [archiveYear, setArchiveYear] = useState("all");
  const [archiveFolderModalOpen, setArchiveFolderModalOpen] = useState(false);
  const [archiveFolderEditId, setArchiveFolderEditId] = useState(null);
  const [archiveFolderDraft, setArchiveFolderDraft] = useState({ name: "", event_date: "", emoji: ARCHIVE_FOLDER_ICONS[0] });
  const [archiveComposer, setArchiveComposer] = useState("");
  const [archiveItemFilter, setArchiveItemFilter] = useState("all");
  const [presentationsLoading, setPresentationsLoading] = useState(true);
  const [presentationsError, setPresentationsError] = useState("");
  const [presentationModalOpen, setPresentationModalOpen] = useState(false);
  const [presentationFile, setPresentationFile] = useState(null);
  const [presentationTitle, setPresentationTitle] = useState("");
  const [uploadingPresentation, setUploadingPresentation] = useState(false);
  const [taskDraft, setTaskDraft] = useState("");
  const [draft, setDraft] = useState(() => ({
    title: "",
    date: dateInputValue(new Date()),
    time: "10:00",
    platform: "Instagram",
    type: "Image",
    status: "À préparer",
  }));

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
  }, [saved]);

  useEffect(() => { localStorage.setItem("inside-odc:xalette-ideas-v1", JSON.stringify(ideas)); }, [ideas]);
  useEffect(() => { localStorage.setItem("inside-odc:xalette-weekly-tasks-v1", JSON.stringify(weeklyTasks)); }, [weeklyTasks]);

  useEffect(() => {
    let active = true;
    api.get("/xalette/presentations")
      .then((response) => { if (active) setPresentations(response.data || []); })
      .catch((error) => { if (active) setPresentationsError(error?.response?.data?.error || "Impossible de charger les PowerPoints."); })
      .finally(() => { if (active) setPresentationsLoading(false); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    api.get("/xalette/archive/folders").then(({ data }) => { if (active) setArchiveFolders(data || []); })
      .catch((error) => { if (active) setArchiveError(archiveApiError(error, "Impossible de charger les dossiers.")); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!archiveFolderId) { setArchiveItems([]); return undefined; }
    let active = true;
    setArchiveLoading(true);
    api.get(`/xalette/archive/folders/${archiveFolderId}/items`)
      .then(({ data }) => { if (active) setArchiveItems(data || []); })
      .catch((error) => { if (active) setArchiveError(archiveApiError(error, "Impossible de charger ce dossier.")); })
      .finally(() => { if (active) setArchiveLoading(false); });
    return () => { active = false; };
  }, [archiveFolderId]);

  useEffect(() => {
    let active = true;
    const objectUrls = [];
    const photos = archiveItems.filter((item) => item.kind === "file" && item.mime_type?.startsWith("image/"));
    Promise.all(photos.map(async (item) => {
      try {
        const { data } = await api.get(`/xalette/archive/items/${item.id}/download`, { responseType: "blob" });
        const url = URL.createObjectURL(data);
        objectUrls.push(url);
        return [item.id, url];
      } catch { return [item.id, null]; }
    })).then((entries) => { if (active) setArchivePreviews(Object.fromEntries(entries.filter(([, url]) => url))); });
    return () => { active = false; objectUrls.forEach((url) => URL.revokeObjectURL(url)); };
  }, [archiveItems]);

  useEffect(() => {
    let active = true;
    api.get("/xalette/contents")
      .then((response) => { if (active) setContentAssets(response.data || []); })
      .catch((error) => { if (active) setContentsError(error?.response?.data?.error || "Impossible de charger les contenus."); })
      .finally(() => { if (active) setContentsLoading(false); });
    return () => { active = false; };
  }, []);

  const weekStart = startOfWeek(weekDate, { weekStartsOn: 1 });
  const weekEnd = addDays(weekStart, 5);
  const days = Array.from({ length: 6 }, (_, index) => addDays(weekStart, index));
  const months = Array.from({ length: 12 }, (_, index) => new Date(weekDate.getFullYear(), index, 1));
  const monthTheme = MONTH_THEMES[addDays(weekStart, 3).getMonth()];
  const weekMood = saved.moods?.[dateInputValue(weekStart)] || "";
  const checklistWeekKey = dateInputValue(startOfWeek(checklistWeek, { weekStartsOn: 1 }));
  const currentChecklist = weeklyTasks[checklistWeekKey] || [];
  const sortedPosts = useMemo(
    () => [...saved.posts].sort((a, b) => `${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`)),
    [saved.posts],
  );
  const todayKey = dateInputValue(new Date());
  const todaysPosts = sortedPosts.filter((post) => post.date === todayKey);
  const postsToPublishToday = todaysPosts.filter((post) => post.status !== "Publiée");
  const postsInValidation = saved.posts.filter((post) => post.status === "En validation");
  const pendingWeeklyTasks = currentChecklist.filter((task) => !task.done);
  const archiveYears = [...new Set(archiveFolders.map((folder) => folder.event_date?.slice(0, 4)).filter(Boolean))].sort((a, b) => b.localeCompare(a));
  const visibleArchiveFolders = archiveFolders.filter((folder) => {
    const matchesSearch = folder.name.toLocaleLowerCase("fr").includes(archiveSearch.trim().toLocaleLowerCase("fr"));
    const matchesYear = archiveYear === "all" || folder.event_date?.slice(0, 4) === archiveYear;
    return matchesSearch && matchesYear;
  });
  const selectedDemoNetwork = DEMO_NETWORK_STATS.find((item) => item.name === demoNetworkName) || DEMO_NETWORK_STATS[0];
  const selectedDemoMetric = DEMO_METRICS.find((item) => item.key === demoMetricKey) || DEMO_METRICS[0];
  const demoChartData = DEMO_MONTHS.map((month, index) => ({
    month,
    value: selectedDemoNetwork.trend[demoMetricKey][index],
  }));
  const demoTotals = DEMO_NETWORK_STATS.reduce((total, item) => ({
    publications: total.publications + item.trend.publications[item.trend.publications.length - 1],
    followers: total.followers + item.followers,
    impressions: total.impressions + item.impressions,
    mentions: total.mentions + item.mentions,
    likes: total.likes + item.likes,
  }), { publications: 0, followers: 0, impressions: 0, mentions: 0, likes: 0 });
  const toggleTask = (id) => setSaved((current) => ({
    ...current,
    tasks: current.tasks.map((task) => task.id === id ? { ...task, done: !task.done } : task),
  }));

  const updateWeekTasks = (updater) => setWeeklyTasks((current) => ({
    ...current,
    [checklistWeekKey]: updater(current[checklistWeekKey] || []),
  }));

  const addWeeklyTask = (event) => {
    event.preventDefault();
    const label = taskDraft.trim();
    if (!label) return;
    updateWeekTasks((tasks) => [...tasks, { id: crypto.randomUUID(), label, done: false }]);
    setTaskDraft("");
  };

  const saveWeeklyTaskEdit = (event, id) => {
    event.preventDefault();
    const label = editTaskDraft.trim();
    if (label) updateWeekTasks((tasks) => tasks.map((task) => task.id === id ? { ...task, label } : task));
    setEditingTaskId(null);
  };

  const deleteWeeklyTask = (id) => updateWeekTasks((tasks) => tasks.filter((task) => task.id !== id));

  const addTask = (event) => {
    event.preventDefault();
    const label = taskDraft.trim();
    if (!label) return;
    setSaved((current) => ({
      ...current,
      tasks: [...current.tasks, { id: crypto.randomUUID(), label, done: false }],
    }));
    setTaskDraft("");
  };

  const addPost = (event) => {
    event.preventDefault();
    if (!draft.title.trim() || !draft.date) return;
    setSaved((current) => ({
      ...current,
      posts: editingPostId
        ? current.posts.map((post) => post.id === editingPostId ? { ...post, ...draft, title: draft.title.trim() } : post)
        : [...current.posts, { ...draft, title: draft.title.trim(), id: crypto.randomUUID() }],
    }));
    setModalOpen(false);
    setEditingPostId(null);
    setDraft({ title: "", date: dateInputValue(weekDate), time: "10:00", platform: "Instagram", type: "Image", status: "À préparer" });
  };

  const editPost = (post) => {
    setEditingPostId(post.id);
    setDraft({ title: post.title, date: post.date, time: post.time, platform: post.platform, type: post.type, status: post.status });
    setModalOpen(true);
  };

  const downloadWeeklyPlan = () => {
    const previousTitle = document.title;
    document.title = `ODC-Planning-${dateInputValue(weekStart)}`;
    window.addEventListener("afterprint", () => { document.title = previousTitle; }, { once: true });
    window.print();
  };

  const updatePostStatus = (postId, status) => setSaved((current) => ({
    ...current,
    posts: current.posts.map((post) => post.id === postId ? { ...post, status } : post),
  }));

  const deletePost = (postId) => setSaved((current) => ({
    ...current,
    posts: current.posts.filter((post) => post.id !== postId),
  }));

  const editNetwork = (network) => {
    setNetworkDraft({ ...emptyNetwork(), ...network });
    setNetworkModalOpen(true);
  };

  const saveNetwork = (event) => {
    event.preventDefault();
    const name = networkDraft.name.trim();
    if (!name) return;
    setSaved((current) => {
      const existing = current.networks.some((network) => network.id === networkDraft.id);
      const network = { ...networkDraft, name, id: networkDraft.id || crypto.randomUUID() };
      return {
        ...current,
        networks: existing
          ? current.networks.map((item) => item.id === network.id ? network : item)
          : [...current.networks, network],
      };
    });
    setNetworkModalOpen(false);
  };

  const choosePresentation = (file) => {
    setPresentationFile(file || null);
    if (file) setPresentationTitle(file.name.replace(/\.pptx?$/i, ""));
  };

  const uploadPresentation = async (event) => {
    event.preventDefault();
    if (!presentationFile || !presentationTitle.trim()) return;
    setUploadingPresentation(true);
    setPresentationsError("");
    try {
      const formData = new FormData();
      formData.append("file", presentationFile);
      formData.append("title", presentationTitle.trim());
      const response = await api.post("/xalette/presentations", formData, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      setPresentations((current) => [response.data, ...current]);
      setPresentationModalOpen(false);
      setPresentationFile(null);
      setPresentationTitle("");
    } catch (error) {
      setPresentationsError(error?.response?.data?.error || "Le PowerPoint n’a pas pu être déposé.");
    } finally {
      setUploadingPresentation(false);
    }
  };

  const downloadPresentation = async (presentation) => {
    try {
      const response = await api.get(`/xalette/presentations/${presentation.id}/download`, { responseType: "blob" });
      const url = URL.createObjectURL(response.data);
      const link = document.createElement("a");
      link.href = url;
      link.download = presentation.filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      setPresentationsError(error?.response?.data?.error || "Le téléchargement a échoué.");
    }
  };

  const uploadContent = async (event) => {
    event.preventDefault();
    if (!contentFile) return;
    setUploadingContent(true);
    setContentsError("");
    try {
      const formData = new FormData();
      formData.append("file", contentFile);
      formData.append("title", contentTitle.trim() || contentFile.name);
      const response = await api.post("/xalette/contents", formData, { headers: { "Content-Type": "multipart/form-data" } });
      setContentAssets((current) => [response.data, ...current]);
      setContentFile(null);
      setContentTitle("");
      const input = document.getElementById("xalette-content-file");
      if (input) input.value = "";
    } catch (error) {
      setContentsError(error?.response?.data?.error || "Le contenu n’a pas pu être déposé.");
    } finally {
      setUploadingContent(false);
    }
  };

  const downloadContent = async (asset) => {
    try {
      const response = await api.get(`/xalette/contents/${asset.id}/download`, { responseType: "blob" });
      const url = URL.createObjectURL(response.data);
      const link = document.createElement("a");
      link.href = url;
      link.download = asset.filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      setContentsError(error?.response?.data?.error || "Le téléchargement a échoué.");
    }
  };

  const createArchiveFolder = async (event) => {
    event.preventDefault();
    const { name, event_date, emoji } = archiveFolderDraft;
    if (!name.trim() || !event_date) return;
    setArchiveError("");
    try {
      if (archiveFolderEditId) {
        const folder = archiveFolders.find((item) => item.id === archiveFolderEditId);
        const { data } = await api.patch(`/xalette/archive/folders/${archiveFolderEditId}`, { ...folder, name: name.trim(), event_date, emoji });
        setArchiveFolders((current) => current.map((item) => item.id === archiveFolderEditId ? { ...item, ...data } : item));
        setArchiveFolderEditId(null);
        setArchiveFolderModalOpen(false);
        return;
      }
      const { data } = await api.post("/xalette/archive/folders", { name: name.trim(), emoji, color: "pink", event_date });
      setArchiveFolders((current) => [data, ...current]);
      setArchiveFolderId(data.id);
      setArchiveFolderDraft({ name: "", event_date: "", emoji: ARCHIVE_FOLDER_ICONS[0] }); setArchiveFolderModalOpen(false);
    } catch (error) { setArchiveError(archiveApiError(error, "Impossible de créer le dossier.")); }
  };

  const renameArchiveFolder = async (folder) => {
    setArchiveFolderEditId(folder.id);
    setArchiveFolderDraft({ name: folder.name, event_date: folder.event_date?.slice(0, 10) || "", emoji: folder.emoji && folder.emoji !== "📁" ? folder.emoji : ARCHIVE_FOLDER_ICONS[0] });
    setArchiveFolderModalOpen(true);
  };

  const deleteArchiveFolder = async (folder) => {
    if (!window.confirm(`Supprimer « ${folder.name} » et tout son contenu ?`)) return;
    try {
      await api.delete(`/xalette/archive/folders/${folder.id}`);
      setArchiveFolders((current) => current.filter((item) => item.id !== folder.id));
      if (archiveFolderId === folder.id) setArchiveFolderId(null);
    } catch (error) { setArchiveError(archiveApiError(error, "La suppression a échoué.")); }
  };

  const saveArchiveText = async (event) => {
    event.preventDefault();
    if (!archiveFolderId || !archiveTitle.trim() || !archiveBody.trim()) return;
    try {
      const { data } = await api.post(`/xalette/archive/folders/${archiveFolderId}/items/text`, { title: archiveTitle.trim(), body: archiveBody.trim() });
      setArchiveItems((current) => [data, ...current]); setArchiveFolders((current) => current.map((f) => f.id === archiveFolderId ? { ...f, item_count: Number(f.item_count || 0) + 1 } : f));
      setArchiveTitle(""); setArchiveBody(""); setArchiveComposer(""); setArchiveError("");
    } catch (error) { setArchiveError(archiveApiError(error, "Impossible d’enregistrer le texte.")); }
  };

  const uploadArchiveFile = async (event) => {
    event.preventDefault();
    if (!archiveFolderId || !archiveFiles.length) return;
    const formData = new FormData(); archiveFiles.forEach((file) => formData.append("files", file));
    try {
      const { data } = await api.post(`/xalette/archive/folders/${archiveFolderId}/items/files`, formData, { headers: { "Content-Type": "multipart/form-data" } });
      setArchiveItems((current) => [...data, ...current]); setArchiveFolders((current) => current.map((f) => f.id === archiveFolderId ? { ...f, item_count: Number(f.item_count || 0) + data.length } : f));
      setArchiveFiles([]); event.target.reset(); setArchiveComposer(""); setArchiveError("");
    } catch (error) { setArchiveError(archiveApiError(error, "Impossible d’ajouter ce fichier.")); }
  };

  const editArchiveItem = async (item) => {
    const title = window.prompt("Modifier le titre", item.title);
    if (!title?.trim()) return;
    const body = item.kind === "text" ? window.prompt("Modifier le texte", item.body || "") : item.body;
    if (item.kind === "text" && body === null) return;
    try {
      const { data } = await api.patch(`/xalette/archive/items/${item.id}`, { title: title.trim(), body });
      setArchiveItems((current) => current.map((entry) => entry.id === item.id ? data : entry));
    } catch (error) { setArchiveError(archiveApiError(error, "La modification a échoué.")); }
  };

  const deleteArchiveItem = async (item) => {
    if (!window.confirm(`Supprimer « ${item.title} » ?`)) return;
    try {
      await api.delete(`/xalette/archive/items/${item.id}`); setArchiveItems((current) => current.filter((entry) => entry.id !== item.id));
      setArchiveFolders((current) => current.map((f) => f.id === item.folder_id ? { ...f, item_count: Math.max(0, Number(f.item_count || 0) - 1) } : f));
    } catch (error) { setArchiveError(archiveApiError(error, "La suppression a échoué.")); }
  };

  const downloadArchiveItem = async (item) => {
    try { const { data } = await api.get(`/xalette/archive/items/${item.id}/download`, { responseType: "blob" }); const url = URL.createObjectURL(data); const link = document.createElement("a"); link.href = url; link.download = item.filename || item.title; document.body.appendChild(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
    catch (error) { setArchiveError(archiveApiError(error, "Le téléchargement a échoué.")); }
  };

  const openNewPost = (date = weekDate) => {
    setEditingPostId(null);
    setDraft({ title: "", date: dateInputValue(date), time: "10:00", platform: "Instagram", type: "Image", status: "À préparer" });
    setModalOpen(true);
  };

  if (!spaceEntered) {
    return (
      <section className="xalette-welcome fixed inset-0 z-[200] flex min-h-screen items-center justify-center overflow-x-hidden overflow-y-auto bg-gradient-to-br from-rose-100 via-pink-50 to-orange-100 p-3 sm:p-5" aria-label="Bienvenue dans Xalette Space">
        <div className="pointer-events-none absolute -left-20 top-10 h-72 w-72 rounded-full bg-pink-300/50 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 right-0 h-96 w-96 rounded-full bg-violet-200/60 blur-3xl" />
        <div className="relative my-auto w-full max-w-6xl overflow-hidden rounded-[2rem] border border-white/80 bg-gradient-to-r from-pink-200/90 via-purple-100/95 to-orange-100/90 p-4 shadow-2xl shadow-rose-300/40 sm:p-8 lg:p-16">
          <span className="absolute right-[12%] top-8 animate-bounce text-4xl">✨</span><span className="absolute right-[7%] top-24 animate-pulse text-5xl">⭐</span><span className="absolute bottom-10 right-[10%] animate-bounce text-3xl [animation-delay:300ms]">💖</span><span className="absolute bottom-12 left-[8%] animate-pulse text-3xl">🌸</span>
          <div className="relative z-10 flex flex-col items-center gap-5 text-center md:gap-8 md:flex-row md:text-left">
            <div className="sticker-sprite h-40 w-40 shrink-0 rounded-[2rem] border-[6px] border-white shadow-xl shadow-pink-300/40 sm:h-52 sm:w-52" style={{ backgroundPosition: "0% 0%" }} role="img" aria-label="Sticker Xalette souriante avec les doigts croisés" />
            <div className="flex-1">
              <span className="inline-flex items-center gap-2 rounded-full border border-pink-200 bg-white/80 px-4 py-2 text-xs font-extrabold uppercase tracking-[0.18em] text-pink-700">💌 Mon studio de community management</span>
              <h1 className="mt-4 break-words font-serif text-4xl font-black italic tracking-tight text-pink-600 sm:mt-5 sm:text-6xl lg:text-8xl">Bienvenue Assy !</h1>
              <p className="mt-3 text-base font-semibold text-fuchsia-950 sm:mt-4 sm:text-xl lg:text-2xl">{format(new Date(), "EEEE d MMMM", { locale: fr }).replace(/^./, (letter) => letter.toLocaleUpperCase("fr-FR"))} · prête à briller aujourd’hui ? ✨</p>
              <p className="mx-auto mt-3 max-w-2xl text-sm leading-relaxed text-fuchsia-900/80 md:mx-0 sm:text-base">Mes idées, mes publications, mon calendrier et ma communauté m’attendent dans mon espace à moi. Installe-toi, tu es chez moi. 🧡</p>
              <button type="button" onClick={() => { setActiveSection("home"); setSpaceEntered(true); }} className="mt-6 inline-flex max-w-full items-center justify-center gap-2 rounded-full bg-gradient-to-r from-pink-600 via-rose-500 to-orange-400 px-5 py-3 text-base font-black text-white shadow-lg shadow-pink-400/40 transition hover:-translate-y-1 hover:scale-105 hover:shadow-xl focus:outline-none focus:ring-4 focus:ring-pink-200 sm:mt-8 sm:gap-3 sm:px-8 sm:py-4 sm:text-xl lg:px-10 lg:py-5 lg:text-2xl">Découvre CM Xalette Space <span className="text-xl sm:text-2xl">💫</span></button>
            </div>
          </div>
          <div className="pointer-events-none absolute -right-20 -top-24 h-72 w-72 rounded-full border-[36px] border-white/20" />
        </div>
        <style>{`.xalette-welcome{animation:xaletteWelcomeIn .65s cubic-bezier(.2,.8,.2,1) both}.xalette-welcome .sticker-sprite{background-image:url('/xalette/stickers-ede.jpeg');background-size:300% 200%;background-repeat:no-repeat}@keyframes xaletteWelcomeIn{from{opacity:0;transform:scale(.985)}to{opacity:1;transform:scale(1)}}@media(prefers-reduced-motion:reduce){.xalette-welcome{animation:none}}`}</style>
      </section>
    );
  }

  return (
    <div className="min-h-screen w-full overflow-x-clip bg-gradient-to-br from-pink-50 via-white to-orange-50 p-0">
      <main aria-label="XALLETTE SPACE" className="flex min-h-screen w-full flex-col gap-3 pb-4 md:flex-row md:items-start md:gap-0 md:pb-0">
      <nav className="flex w-full shrink-0 flex-col gap-4 rounded-none border-0 bg-gradient-to-b from-pink-100 via-rose-50 to-violet-100 p-0 shadow-none md:fixed md:left-0 md:top-16 md:z-30 md:h-fit md:w-[280px] md:border-r md:border-r-pink-200 md:p-0 lg:top-[4.5rem]" aria-label="Navigation du centre Xalette">
        {[{ key: "home", emoji: "🏠", title: "Accueil", subtitle: "Tableau de bord", icon: "bg-pink-100" }, { key: "networks", emoji: "📱", title: "Mes réseaux", subtitle: "Tous les comptes ODC", icon: "bg-pink-100" }, { key: "calendar", emoji: "🗓️", title: "Calendrier éditorial", subtitle: "Planification des contenus", icon: "bg-violet-100" }, { key: "tasks", emoji: "✅", title: "Pipeline", subtitle: "Checklist des tâches", icon: "bg-amber-100" }, { key: "ideas", emoji: "💡", title: "Idées de contenu", subtitle: "Idées et hashtags habituels", icon: "bg-sky-100" }, { key: "dashboard", emoji: "📊", title: "Rapports", subtitle: "Données Lumen du mois", icon: "bg-emerald-100" }, { key: "archives", emoji: "🗂️", title: "Archive événements", subtitle: "Médias par nom et date", icon: "bg-orange-100" }].map((item) => <button key={item.key} type="button" onClick={() => setActiveSection(item.key)} aria-current={activeSection === item.key ? "page" : undefined} className={`flex w-full min-w-0 items-center gap-3 rounded-2xl border-2 px-3 py-3 text-left transition ${activeSection === item.key ? "border-pink-400 bg-white text-fuchsia-950 shadow-sm" : "border-transparent bg-white/65 text-fuchsia-950 hover:border-pink-200 hover:bg-white"}`}><span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-base ${item.icon}`}>{item.emoji}</span><span className="min-w-0"><span className="block truncate text-base font-extrabold leading-tight">{item.title}</span><span className="block truncate text-xs text-fuchsia-800/75">{item.subtitle}</span></span></button>)}
      </nav>
      <div className="flex min-w-0 flex-1 flex-col gap-4 p-2 sm:p-3 md:ml-[280px] md:w-[calc(100%-280px)] md:flex-none md:px-4 md:pb-4 md:pt-0 xl:px-5 xl:pb-5 xl:pt-0">
      <header className="relative flex min-h-40 items-center gap-4 overflow-hidden rounded-3xl bg-gradient-to-r from-pink-200 via-purple-200 to-orange-100 p-4 shadow-sm sm:min-h-48 sm:px-6 sm:py-5">
        <div className="sticker-sprite z-10 h-20 w-20 shrink-0 rounded-2xl border-4 border-white bg-white shadow-lg sm:h-28 sm:w-28" style={{ backgroundPosition: "0% 0%" }} role="img" aria-label="Portrait illustré de Xalette" />
        <div className="relative z-10 min-w-0 flex-1"><h1 className="whitespace-nowrap text-[clamp(1rem,3vw,3rem)] font-black tracking-tight text-pink-600">#CM_XALETTE SPACE</h1><p className="mt-1 text-xs font-semibold text-fuchsia-950 sm:text-sm lg:text-base">Mon centre de création et de communauté ✨</p></div>
        <div className="ml-auto hidden items-center gap-2 lg:flex" aria-label="Icônes animées CM Xalette">
          <span title="Mentionner" className="cm-social-float flex h-10 w-10 items-center justify-center rounded-full border-2 border-white bg-gradient-to-br from-pink-500 to-rose-400 text-xl font-black text-white shadow" style={{ animationDelay: "0ms" }}>@</span><span title="Hashtag" className="cm-social-float flex h-9 w-9 items-center justify-center rounded-xl border-2 border-white bg-gradient-to-br from-violet-400 to-fuchsia-400 text-lg font-black text-white shadow" style={{ animationDelay: "280ms" }}>#</span><span title="J’aime" className="cm-social-float flex h-10 w-10 items-center justify-center rounded-full border-2 border-white bg-gradient-to-br from-rose-400 to-pink-500 text-white shadow" style={{ animationDelay: "520ms" }}><Heart className="h-5 w-5 fill-current" /></span><span title="Commenter" className="cm-social-float flex h-9 w-9 items-center justify-center rounded-xl border-2 border-white bg-gradient-to-br from-fuchsia-400 to-purple-400 text-white shadow" style={{ animationDelay: "160ms" }}><MessageCircle className="h-4 w-4 fill-current" /></span><span title="Republier" className="cm-social-float flex h-10 w-10 items-center justify-center rounded-full border-2 border-white bg-gradient-to-br from-pink-400 to-orange-300 text-2xl font-black text-white shadow" style={{ animationDelay: "760ms" }}>↻</span>
        </div><span className="pointer-events-none absolute right-8 top-4 text-3xl opacity-70">✨</span><span className="pointer-events-none absolute bottom-3 right-10 text-2xl opacity-70">💖</span><span className="pointer-events-none -right-10 -top-20 absolute h-56 w-56 rounded-full border-[28px] border-white/20" />
      </header>
      {activeSection === "home" && <section className="flex flex-wrap items-center gap-3 rounded-2xl border border-rose-200 bg-gradient-to-r from-white via-pink-50 to-rose-100 px-4 py-3 shadow-sm sm:px-6" aria-label="Cette semaine"><span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white text-xl shadow-sm">🗓️</span><div className="min-w-0"><p className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-rose-600">Cette semaine ✨</p><p className="text-sm font-black text-fuchsia-950 sm:text-base">{format(weekStart, "d MMMM", { locale: fr })} – {format(weekEnd, "d MMMM yyyy", { locale: fr })}</p></div><p className="ml-auto hidden text-xs font-semibold text-rose-800 sm:block">Mon planning, mes idées et mes publications 💌</p></section>}

      {activeSection === "home" ? (
        <section className="min-h-[calc(100vh-2rem)] space-y-4 rounded-[1.5rem] bg-gradient-to-br from-rose-100 via-pink-50 to-violet-100 p-3 sm:p-4 lg:p-5" aria-label="Tableau de bord de la community manager">
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">{[{ value: postsToPublishToday.length, label: "posts à publier aujourd’hui" }, { value: pendingWeeklyTasks.length, label: "tâches à finir" }, { value: postsInValidation.length, label: "posts en validation" }, { value: ideas.length, label: "idées à explorer" }].map((metric) => <article key={metric.label} className="rounded-3xl border border-white bg-white p-3 text-center shadow-md shadow-pink-100/70 sm:p-4"><p className="text-3xl font-black text-pink-600 sm:text-4xl">{metric.value}</p><p className="mt-1 text-xs font-semibold text-fuchsia-900 sm:text-sm">{metric.label}</p></article>)}</div>
          <div className="grid items-start gap-4 xl:grid-cols-3">
            <section className="min-h-56 rounded-3xl border border-white bg-white p-4 shadow-md shadow-pink-100/70 sm:p-5"><h3 className="flex items-center gap-3 text-lg font-extrabold text-fuchsia-950 xl:text-xl"><span>📌</span>Posts du jour</h3>{todaysPosts.length ? <div className="mt-4 space-y-2">{todaysPosts.slice(0, 4).map((post) => <article key={post.id} className="rounded-xl border border-pink-100 bg-pink-50/60 p-3"><p className="text-sm font-bold text-fuchsia-950">{post.title}</p><div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] font-semibold text-fuchsia-800"><span className="rounded-full border border-pink-200 bg-white px-2 py-1">⏰ {post.time}</span><span className="rounded-full border border-pink-200 bg-white px-2 py-1">📸 {post.platform}</span><span className="rounded-full border border-pink-200 bg-white px-2 py-1">{post.status}</span></div></article>)}</div> : <p className="mt-4 rounded-xl bg-pink-50 p-3 text-xs text-fuchsia-800">Aucun post programmé aujourd’hui. Une bonne occasion d’en imaginer un ! ✨</p>}<button type="button" onClick={() => setActiveSection("calendar")} className="mt-3 rounded-full border-2 border-pink-300 px-3 py-1.5 text-xs font-bold text-pink-600 hover:bg-pink-50">Ouvrir le calendrier →</button></section>
            <section className="min-h-56 rounded-3xl border border-white bg-white p-4 shadow-md shadow-pink-100/70 sm:p-5"><h3 className="flex items-center gap-3 text-lg font-extrabold text-fuchsia-950 xl:text-xl"><span>🔥</span>Tâches urgentes</h3>{pendingWeeklyTasks.length ? <div className="mt-4 space-y-2">{pendingWeeklyTasks.slice(0, 4).map((task) => <button key={task.id} type="button" onClick={() => updateWeekTasks((current) => current.map((item) => item.id === task.id ? { ...item, done: true } : item))} className="flex w-full items-start gap-2 border-b border-dashed border-pink-200 pb-2.5 text-left text-xs font-semibold text-fuchsia-950"><span className="mt-0.5 h-4 w-4 shrink-0 rounded-md border-2 border-pink-300"/><span className="min-w-0 flex-1">{task.label}</span><span className="shrink-0 rounded-full bg-pink-100 px-2 py-1 text-[10px] font-bold text-pink-600">À faire</span></button>)}</div> : <p className="mt-4 rounded-xl bg-rose-50 p-3 text-xs text-rose-800">Toutes les tâches de la semaine sont terminées ! 🎉</p>}<button type="button" onClick={() => setActiveSection("tasks")} className="mt-3 rounded-full border-2 border-pink-300 px-3 py-1.5 text-xs font-bold text-pink-600 hover:bg-pink-50">Ouvrir mon pipeline →</button></section>
            <section className="min-h-56 rounded-3xl border border-white bg-white p-4 shadow-md shadow-pink-100/70 sm:p-5"><h3 className="flex items-center gap-3 text-lg font-extrabold text-fuchsia-950 xl:text-xl"><span>📊</span>Ce mois sur Lumen</h3><p className="mt-1 text-[10px] font-semibold text-violet-600">Aperçu de démonstration</p><div className="mt-4 grid grid-cols-2 gap-2"><div><p className="text-2xl font-black text-pink-600 sm:text-3xl">{demoTotals.publications}</p><p className="mt-1 text-xs text-fuchsia-800">publications</p></div><div><p className="text-2xl font-black text-pink-600 sm:text-3xl">{(demoTotals.impressions / 1_000_000).toFixed(1).replace(".", ",")} M</p><p className="mt-1 text-xs text-fuchsia-800">portée estimée</p></div></div><button type="button" onClick={() => setActiveSection("dashboard")} className="mt-4 rounded-full border-2 border-pink-300 px-3 py-1.5 text-xs font-bold text-pink-600 hover:bg-pink-50">Voir le rapport</button></section>
          </div>
        </section>
      ) : activeSection === "ideas" ? (
        <section className="space-y-4 rounded-3xl border border-orange-200 bg-orange-50/50 p-5" aria-label="Idées de contenu">
          <div><p className="text-xs font-extrabold uppercase tracking-wider text-orange-700">Studio créatif</p><h2 className="mt-1 text-2xl font-black text-slate-900">Idées de contenu</h2><p className="mt-1 text-sm text-slate-600">Note les idées à préparer pour les prochaines publications.</p></div>
          <form onSubmit={(event) => { event.preventDefault(); const value = ideaDraft.trim(); if (value) { setIdeas((current) => [{ id: crypto.randomUUID(), text: value, createdAt: new Date().toISOString() }, ...current]); setIdeaDraft(""); } }} className="flex gap-2"><input value={ideaDraft} onChange={(event) => setIdeaDraft(event.target.value)} placeholder="Ex. Portrait d’un entrepreneur accompagné…" className="min-w-0 flex-1 rounded-xl border border-orange-200 bg-white px-3 py-2.5 text-sm"/><button className="rounded-xl bg-orange-600 px-4 py-2 text-sm font-bold text-white">Ajouter l’idée</button></form>
          {ideas.length ? <div className="grid gap-3 sm:grid-cols-2">{ideas.map((idea) => <article key={idea.id} className="flex items-start justify-between gap-3 rounded-2xl border border-orange-100 bg-white p-4"><p className="text-sm font-semibold text-slate-800">{idea.text}</p><button type="button" onClick={() => setIdeas((current) => current.filter((item) => item.id !== idea.id))} aria-label="Supprimer l’idée" className="text-slate-400 hover:text-red-600"><X className="h-4 w-4"/></button></article>)}</div> : <p className="rounded-2xl bg-white p-6 text-center text-sm text-slate-500">Tes idées enregistrées apparaîtront ici.</p>}
        </section>
      ) : activeSection === "tasks" ? (
        <section className="grid items-start gap-5 lg:grid-cols-2" aria-label="Checklist et coin créatif de la semaine">
          <div className="rounded-3xl border border-rose-200 bg-gradient-to-r from-rose-50 via-white to-red-50 p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-xs font-extrabold uppercase tracking-wider text-rose-700">Organisation semaine par semaine</p><h2 className="mt-1 text-2xl font-black text-slate-900">Ma checklist CM 💌</h2></div><span className="rounded-full bg-rose-100 px-3 py-1 text-xs font-bold text-rose-700">{currentChecklist.filter((task) => task.done).length}/{currentChecklist.length} terminées</span></div>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-100 bg-white p-3"><div className="flex items-center gap-2"><button type="button" aria-label="Semaine précédente" onClick={() => setChecklistWeek((date) => addWeeks(date, -1))} className="rounded-xl border border-rose-200 p-2 text-rose-700 hover:bg-rose-50"><ChevronLeft className="h-4 w-4"/></button><div className="min-w-[180px] text-center"><p className="text-[10px] font-extrabold uppercase tracking-wider text-rose-500">Semaine du</p><p className="font-bold text-slate-800">{format(checklistWeek, "d MMM", { locale: fr })} – {format(addDays(checklistWeek, 6), "d MMM yyyy", { locale: fr })}</p></div><button type="button" aria-label="Semaine suivante" onClick={() => setChecklistWeek((date) => addWeeks(date, 1))} className="rounded-xl border border-rose-200 p-2 text-rose-700 hover:bg-rose-50"><ChevronRight className="h-4 w-4"/></button></div><button type="button" onClick={() => setChecklistWeek(startOfWeek(new Date(), { weekStartsOn: 1 }))} className="rounded-xl bg-rose-600 px-3 py-2 text-xs font-bold text-white hover:bg-rose-700">Cette semaine</button></div>
            <div className="mt-4 space-y-2">{currentChecklist.map((task) => <div key={task.id} className="flex flex-wrap items-center gap-2 rounded-xl border border-rose-100 bg-white px-3 py-2.5"><button type="button" onClick={() => updateWeekTasks((tasks) => tasks.map((item) => item.id === task.id ? { ...item, done: !item.done } : item))} className="flex min-w-0 flex-1 items-center gap-3 text-left">{task.done ? <CheckCircle2 className="h-5 w-5 shrink-0 text-rose-600"/> : <Circle className="h-5 w-5 shrink-0 text-rose-300"/>}<span className={`text-sm ${task.done ? "text-slate-400 line-through" : "text-slate-700"}`}>{task.label}</span></button><button type="button" onClick={() => { setEditingTaskId(task.id); setEditTaskDraft(task.label); }} aria-label={`Modifier ${task.label}`} className="rounded-lg p-2 text-rose-500 hover:bg-rose-50"><Pencil className="h-4 w-4"/></button><button type="button" onClick={() => deleteWeeklyTask(task.id)} aria-label={`Supprimer ${task.label}`} className="rounded-lg p-2 text-rose-500 hover:bg-rose-50"><Trash2 className="h-4 w-4"/></button>{editingTaskId === task.id && <form onSubmit={(event) => saveWeeklyTaskEdit(event, task.id)} className="flex w-full gap-2"><input autoFocus value={editTaskDraft} onChange={(event) => setEditTaskDraft(event.target.value)} className="min-w-0 flex-1 rounded-lg border border-rose-200 px-3 py-2 text-sm"/><button className="rounded-lg bg-rose-600 px-3 py-2 text-xs font-bold text-white">Enregistrer</button><button type="button" onClick={() => setEditingTaskId(null)} className="rounded-lg border border-rose-200 px-3 py-2 text-xs font-bold text-rose-700">Annuler</button></form>}</div>)}</div>
            <form onSubmit={addWeeklyTask} className="mt-3 flex gap-2"><input value={taskDraft} onChange={(event) => setTaskDraft(event.target.value)} placeholder="Ajouter une tâche à cette semaine…" className="min-w-0 flex-1 rounded-xl border border-rose-200 px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-rose-100"/><button aria-label="Ajouter une tâche" className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 text-sm font-bold text-white hover:bg-rose-700"><Plus className="h-4 w-4"/>Ajouter</button></form>
          </div>
          <section className="relative overflow-hidden rounded-3xl border-2 border-rose-300 bg-gradient-to-br from-red-100 via-rose-50 to-pink-100 p-5 shadow-lg shadow-rose-200/50" aria-label="Coin créatif de la community manager"><div className="pointer-events-none absolute -right-8 -top-10 h-40 w-40 rounded-full bg-red-300/40 blur-2xl"/><div className="relative"><p className="text-xs font-extrabold uppercase tracking-[0.16em] text-red-700">♡ Coin créatif de la CM ♡</p><h3 className="mt-1 text-xl font-black text-red-950">Ta dose d’inspiration</h3><p className="mt-1 text-sm text-rose-800">Des motivations, astuces et défis pour faire rayonner ta communauté.</p><div className="mt-4 space-y-3">{["Chaque idée peut devenir une belle conversation.", "Ta créativité donne une voix à la communauté.", "Un message sincère peut faire toute la différence.", "Tu fais grandir la communauté, une publication à la fois."].map((motivation, index) => <article key={motivation} className={`cm-motivation rounded-2xl border border-rose-200 bg-white/95 p-3 shadow-sm transition hover:-translate-y-1 hover:scale-[1.02] ${index % 2 ? "text-red-800" : "text-rose-700"}`} style={{ animationDelay: `${index * 180}ms` }}><div className="flex items-center gap-3"><span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-red-500 to-rose-400 text-white shadow">{index === 0 ? "✦" : index === 1 ? "♡" : index === 2 ? "✿" : "★"}</span><p className="text-sm font-bold leading-relaxed">{motivation}</p></div></article>)}</div><div className="mt-4 grid gap-3 sm:grid-cols-2"><article className="rounded-2xl border border-red-200 bg-red-50 p-3"><p className="text-xs font-extrabold uppercase tracking-wider text-red-700">Astuce CM 💬</p><p className="mt-1 text-sm font-semibold text-red-950">Pose une question simple pour inviter aux commentaires.</p></article><article className="rounded-2xl border border-rose-200 bg-pink-50 p-3"><p className="text-xs font-extrabold uppercase tracking-wider text-rose-700">Mini défi ❤️</p><p className="mt-1 text-sm font-semibold text-red-950">Réponds avec attention aux premiers commentaires du jour.</p></article></div><button type="button" onClick={() => setMotivationIndex((index) => index + 1)} className="mt-4 rounded-full bg-gradient-to-r from-red-600 to-rose-500 px-4 py-2 text-xs font-extrabold text-white shadow-md transition hover:scale-105 hover:shadow-lg">Encore une dose de motivation ✨</button></div></section>
        </section>
      ) : activeSection === "archives" ? (
        <section className="space-y-5 rounded-[2rem] border border-pink-100 bg-gradient-to-br from-rose-50 via-pink-50 to-violet-50 p-4 shadow-sm sm:p-7" aria-label="Archives des événements">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div><p className="text-xs font-extrabold uppercase tracking-[0.16em] text-pink-700">🗂️ Mémoire de l’équipe</p><h2 className="mt-1 text-3xl font-black text-fuchsia-950">Archive des événements</h2><p className="mt-1 max-w-2xl text-sm text-fuchsia-900/75">Crée un dossier par événement et rassemble photos, vidéos, documents et notes au même endroit.</p></div>
            <button type="button" onClick={() => { setArchiveFolderEditId(null); setArchiveFolderDraft({ name: "", event_date: "", emoji: ARCHIVE_FOLDER_ICONS[0] }); setArchiveFolderModalOpen(true); }} className="inline-flex shrink-0 items-center justify-center gap-2 rounded-full bg-gradient-to-r from-pink-600 to-rose-500 px-5 py-3 text-sm font-extrabold text-white shadow-lg shadow-pink-200 transition hover:-translate-y-0.5"><Plus className="h-4 w-4"/>Ajouter un dossier</button>
          </div>
          {archiveError && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{archiveError}</p>}
          {!archiveFolderId ? <>
            <div className="grid gap-3 rounded-2xl border border-pink-100 bg-white/80 p-3 sm:grid-cols-[minmax(0,1fr)_190px] sm:p-4">
              <label className="relative block"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-pink-400"/><input type="search" value={archiveSearch} onChange={(event) => setArchiveSearch(event.target.value)} placeholder="Rechercher un événement…" aria-label="Rechercher un dossier d’archive" className="w-full rounded-xl border border-pink-200 bg-white py-3 pl-10 pr-3 text-sm text-fuchsia-950 outline-none transition placeholder:text-slate-400 focus:border-pink-400 focus:ring-2 focus:ring-pink-100"/></label>
              <label className="flex items-center gap-2 text-sm font-bold text-fuchsia-900"><span>Année</span><select value={archiveYear} onChange={(event) => setArchiveYear(event.target.value)} aria-label="Filtrer les dossiers par année" className="min-w-0 flex-1 rounded-xl border border-pink-200 bg-white px-3 py-3 text-sm font-semibold outline-none focus:border-pink-400"><option value="all">Toutes</option>{archiveYears.map((year) => <option key={year} value={year}>{year}</option>)}</select></label>
            </div>
            {visibleArchiveFolders.length ? <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{visibleArchiveFolders.map((folder, index) => {
              const palettes = ["bg-pink-200", "bg-violet-200", "bg-amber-200", "bg-sky-200", "bg-emerald-200"];
              return <article key={folder.id} className="group overflow-hidden rounded-[2rem] border-2 border-white bg-white shadow-md shadow-pink-100 transition hover:-translate-y-1 hover:shadow-xl">
                <button type="button" onClick={() => setArchiveFolderId(folder.id)} className={`flex h-36 w-full items-center justify-center ${palettes[index % palettes.length]} text-6xl transition group-hover:brightness-105`} aria-label={`Ouvrir ${folder.name}`}>{folder.emoji && folder.emoji !== "📁" ? folder.emoji : ARCHIVE_FOLDER_ICONS[index % ARCHIVE_FOLDER_ICONS.length]}</button>
                <div className="p-5"><div className="flex items-start justify-between gap-2"><button type="button" onClick={() => setArchiveFolderId(folder.id)} className="text-left text-lg font-extrabold text-fuchsia-950 hover:text-pink-700">{folder.name}</button><div className="flex gap-1"><button type="button" onClick={() => renameArchiveFolder(folder)} aria-label={`Renommer ${folder.name}`} className="rounded-lg p-2 text-slate-500 hover:bg-pink-50 hover:text-pink-700"><Pencil className="h-4 w-4"/></button><button type="button" onClick={() => deleteArchiveFolder(folder)} aria-label={`Supprimer ${folder.name}`} className="rounded-lg p-2 text-slate-400 hover:bg-red-50 hover:text-red-600"><Trash2 className="h-4 w-4"/></button></div></div><p className="mt-1 text-sm text-fuchsia-800">{folder.event_date ? format(new Date(`${folder.event_date.slice(0,10)}T12:00:00`), "d MMMM yyyy", { locale: fr }) : "Date à renseigner"}</p><p className="mt-1 text-sm text-fuchsia-800/75">{folder.item_count || 0} éléments · Ouvrir le dossier →</p></div>
              </article>;
            })}</div> : <div className="rounded-3xl border-2 border-dashed border-pink-200 bg-white/70 p-10 text-center"><span className="text-5xl">📂</span><h3 className="mt-3 text-lg font-extrabold text-fuchsia-950">{archiveFolders.length ? "Aucun événement trouvé" : "Tes événements auront leur dossier ici"}</h3><p className="mt-1 text-sm text-fuchsia-800">{archiveFolders.length ? "Essaie un autre nom ou une autre année." : "Ajoute le premier dossier, puis dépose les souvenirs et documents de l’équipe."}</p></div>}
          </> : (() => {
            const folder = archiveFolders.find((item) => item.id === archiveFolderId);
            const filteredArchiveItems = archiveItems.filter((item) => archiveItemFilter === "all" || (archiveItemFilter === "text" ? item.kind === "text" : archiveItemFilter === "photo" ? item.mime_type?.startsWith("image/") : archiveItemFilter === "video" ? item.mime_type?.startsWith("video/") : item.kind === "file" && !item.mime_type?.startsWith("image/") && !item.mime_type?.startsWith("video/")));
            return <div className="space-y-4 rounded-3xl border border-pink-100 bg-white/90 p-4 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-3"><div className="flex items-center gap-3"><button type="button" onClick={() => setArchiveFolderId(null)} className="rounded-xl border border-pink-200 px-3 py-2 text-sm font-bold text-pink-700 hover:bg-pink-50">← Dossiers</button><div><p className="text-xs font-bold uppercase tracking-wider text-pink-600">Dossier événement</p><h3 className="text-xl font-black text-fuchsia-950">{folder?.emoji && folder.emoji !== "📁" ? folder.emoji : ARCHIVE_FOLDER_ICONS[0]} {folder?.name}</h3></div></div><span className="rounded-full bg-pink-50 px-3 py-1 text-xs font-bold text-pink-700">{archiveItems.length} éléments</span></div>
              <div className="flex flex-wrap gap-2 rounded-2xl bg-pink-50/70 p-2" aria-label="Ajouter un élément au dossier">{[{ key: "photo", label: "📸 Photo" }, { key: "video", label: "🎥 Vidéo" }, { key: "document", label: "📄 Document" }, { key: "text", label: "✍️ Texte" }].map((action) => <button key={action.key} type="button" onClick={() => { setArchiveComposer((current) => current === action.key ? "" : action.key); setArchiveFiles([]); }} aria-pressed={archiveComposer === action.key} className={`rounded-xl px-4 py-2.5 text-sm font-extrabold transition ${archiveComposer === action.key ? "bg-pink-600 text-white shadow" : "bg-white text-fuchsia-900 hover:bg-pink-100"}`}>{action.label}</button>)}</div>
              {archiveComposer === "text" && <form onSubmit={saveArchiveText} className="space-y-3 rounded-2xl border border-violet-100 bg-violet-50/60 p-4"><h4 className="font-extrabold text-fuchsia-950">✍️ Ajouter un texte ou une note</h4><input value={archiveTitle} onChange={(event) => setArchiveTitle(event.target.value)} maxLength={180} placeholder="Titre du texte" className="w-full rounded-xl border border-violet-100 bg-white px-3 py-2 text-sm"/><textarea value={archiveBody} onChange={(event) => setArchiveBody(event.target.value)} maxLength={50000} rows={3} placeholder="Écris une légende, un compte rendu ou une note…" className="w-full resize-y rounded-xl border border-violet-100 bg-white px-3 py-2 text-sm"/><button type="submit" disabled={!archiveTitle.trim() || !archiveBody.trim()} className="rounded-xl bg-violet-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-50"><Plus className="mr-1 inline h-4 w-4"/>Enregistrer le texte</button></form>}
              {["photo", "video", "document"].includes(archiveComposer) && <form onSubmit={uploadArchiveFile} className="space-y-3 rounded-2xl border border-dashed border-pink-200 bg-pink-50/60 p-4"><h4 className="font-extrabold text-fuchsia-950">{archiveComposer === "photo" ? "📸 Ajouter des photos" : archiveComposer === "video" ? "🎥 Ajouter des vidéos" : "📄 Ajouter des documents"}</h4><input type="file" multiple accept={archiveComposer === "photo" ? "image/*" : archiveComposer === "video" ? "video/*" : ".pdf,.doc,.docx,.ppt,.pptx"} onChange={(event) => { const files = Array.from(event.target.files || []); setArchiveFiles(files.slice(0, 5)); setArchiveError(files.length > 5 ? "Choisis 5 fichiers maximum par envoi." : ""); }} className="block w-full text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-white file:px-3 file:py-2 file:font-bold file:text-pink-700"/><p className="text-xs text-fuchsia-800">Jusqu’à 5 fichiers à la fois · 25 Mo par fichier.</p>{archiveFiles.length > 0 && <p className="text-xs font-semibold text-fuchsia-900">{archiveFiles.length} fichier{archiveFiles.length > 1 ? "s" : ""} sélectionné{archiveFiles.length > 1 ? "s" : ""}</p>}<button type="submit" disabled={!archiveFiles.length} className="rounded-xl bg-pink-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-50"><Upload className="mr-1 inline h-4 w-4"/>Déposer{archiveFiles.length ? ` ${archiveFiles.length} fichier${archiveFiles.length > 1 ? "s" : ""}` : ""}</button></form>}
              <div className="flex flex-wrap gap-2 border-b border-pink-100 pb-3" aria-label="Filtrer les éléments">{[{ key: "all", label: "Tout" }, { key: "photo", label: "📸 Photos" }, { key: "video", label: "🎥 Vidéos" }, { key: "document", label: "📄 Documents" }, { key: "text", label: "✍️ Textes" }].map((filter) => <button key={filter.key} type="button" onClick={() => setArchiveItemFilter(filter.key)} aria-pressed={archiveItemFilter === filter.key} className={`rounded-full px-3 py-2 text-xs font-extrabold ${archiveItemFilter === filter.key ? "bg-fuchsia-900 text-white" : "bg-pink-50 text-fuchsia-900 hover:bg-pink-100"}`}>{filter.label}</button>)}</div>{archiveLoading ? <p className="py-8 text-center text-sm text-slate-500">Chargement du dossier…</p> : filteredArchiveItems.length ? <div className="grid gap-3 md:grid-cols-2">{filteredArchiveItems.map((item) => <article key={item.id} className="rounded-2xl border border-slate-100 bg-white p-4 shadow-sm"><div className="flex items-start justify-between gap-3"><div className="min-w-0"><span className="text-xs font-extrabold uppercase tracking-wider text-pink-600">{item.kind === "text" ? "✍️ Texte" : item.mime_type?.startsWith("video/") ? "🎥 Vidéo" : item.mime_type?.startsWith("image/") ? "🖼️ Photo" : "📄 Document"}</span><h4 className="mt-1 break-words font-extrabold text-fuchsia-950">{item.title}</h4>{item.kind === "text" ? <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-slate-600">{item.body}</p> : <p className="mt-1 truncate text-xs text-slate-500">{item.filename} · {formatFileSize(item.file_size)}</p>}{item.mime_type?.startsWith("image/") && <button type="button" onClick={() => setPreviewArchiveItem(item)} className="mt-3 block w-full overflow-hidden rounded-xl bg-pink-50 text-left" aria-label={`Afficher ${item.title}`}>{archivePreviews[item.id] ? <img src={archivePreviews[item.id]} alt={item.title} className="h-48 w-full object-cover"/> : <span className="flex h-32 items-center justify-center text-3xl">📸</span>}<span className="block px-3 py-2 text-xs font-bold text-pink-700">Voir l’aperçu</span></button>}</div><div className="flex shrink-0 gap-1">{item.kind === "file" && <button type="button" onClick={() => downloadArchiveItem(item)} aria-label={`Télécharger ${item.title}`} className="rounded-lg p-2 text-pink-700 hover:bg-pink-50"><Download className="h-4 w-4"/></button>}<button type="button" onClick={() => editArchiveItem(item)} aria-label={`Modifier ${item.title}`} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"><Pencil className="h-4 w-4"/></button><button type="button" onClick={() => deleteArchiveItem(item)} aria-label={`Supprimer ${item.title}`} className="rounded-lg p-2 text-slate-400 hover:bg-red-50 hover:text-red-600"><Trash2 className="h-4 w-4"/></button></div></div></article>)}</div> : <p className="rounded-2xl bg-slate-50 p-7 text-center text-sm text-slate-500">Ce dossier est vide. Ajoute des fichiers ou écris une note.</p>}
            </div>;
          })()}
          {archiveFolderModalOpen && <div className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/45 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) setArchiveFolderModalOpen(false); }}><section role="dialog" aria-modal="true" aria-labelledby="archive-folder-title" className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl"><div className="flex items-start justify-between gap-3"><div><p className="text-xs font-extrabold uppercase tracking-wider text-pink-600">Nouvel événement</p><h3 id="archive-folder-title" className="mt-1 text-xl font-black text-fuchsia-950">{archiveFolderEditId ? "Modifier le dossier" : "Créer un dossier"}</h3></div><button type="button" onClick={() => setArchiveFolderModalOpen(false)} aria-label="Fermer" className="rounded-xl p-2 text-slate-400 hover:bg-slate-100"><X className="h-5 w-5"/></button></div><form onSubmit={createArchiveFolder} className="mt-5 space-y-4"><label className="block text-sm font-bold text-slate-700">Nom de l’événement<input required autoFocus maxLength={180} value={archiveFolderDraft.name} onChange={(event) => setArchiveFolderDraft((draft) => ({ ...draft, name: event.target.value }))} placeholder="Ex. Atelier Hackeuses" className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2.5 font-normal outline-none focus:border-pink-400 focus:ring-2 focus:ring-pink-100"/></label><label className="block text-sm font-bold text-slate-700">Date de l’événement<input required type="date" value={archiveFolderDraft.event_date} onChange={(event) => setArchiveFolderDraft((draft) => ({ ...draft, event_date: event.target.value }))} className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2.5 font-normal outline-none focus:border-pink-400 focus:ring-2 focus:ring-pink-100"/></label><fieldset><legend className="text-sm font-bold text-slate-700">Choisis une icône pour le dossier</legend><div className="mt-2 flex flex-wrap gap-2">{ARCHIVE_FOLDER_ICONS.map((emoji) => <button key={emoji} type="button" onClick={() => setArchiveFolderDraft((draft) => ({ ...draft, emoji }))} aria-label={`Choisir l’icône ${emoji}`} aria-pressed={archiveFolderDraft.emoji === emoji} className={`flex h-10 w-10 items-center justify-center rounded-xl border text-xl transition ${archiveFolderDraft.emoji === emoji ? "border-pink-500 bg-pink-100 ring-2 ring-pink-200" : "border-pink-100 bg-pink-50 hover:bg-pink-100"}`}>{emoji}</button>)}</div></fieldset><div className="flex justify-end gap-2 pt-1"><button type="button" onClick={() => setArchiveFolderModalOpen(false)} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-bold text-slate-600">Annuler</button><button type="submit" disabled={!archiveFolderDraft.name.trim() || !archiveFolderDraft.event_date} className="rounded-xl bg-pink-600 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50">{archiveFolderEditId ? "Enregistrer les modifications" : "Créer le dossier"}</button></div></form></section></div>}
          {previewArchiveItem && <div className="fixed inset-0 z-[130] flex items-center justify-center bg-slate-950/80 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) setPreviewArchiveItem(null); }}><section role="dialog" aria-modal="true" aria-label={`Aperçu de ${previewArchiveItem.title}`} className="w-full max-w-5xl overflow-hidden rounded-3xl bg-white shadow-2xl"><div className="flex items-center justify-between gap-3 border-b border-pink-100 px-4 py-3"><h3 className="min-w-0 truncate font-extrabold text-fuchsia-950">{previewArchiveItem.title}</h3><div className="flex shrink-0 items-center gap-2"><button type="button" onClick={() => downloadArchiveItem(previewArchiveItem)} className="inline-flex items-center gap-2 rounded-xl bg-pink-600 px-3 py-2 text-sm font-bold text-white"><Download className="h-4 w-4"/>Télécharger</button><button type="button" onClick={() => setPreviewArchiveItem(null)} aria-label="Fermer l’aperçu" className="rounded-xl p-2 text-slate-500 hover:bg-slate-100"><X className="h-5 w-5"/></button></div></div><div className="flex max-h-[80vh] items-center justify-center bg-slate-950 p-2">{archivePreviews[previewArchiveItem.id] ? <img src={archivePreviews[previewArchiveItem.id]} alt={previewArchiveItem.title} className="max-h-[76vh] max-w-full object-contain"/> : <p className="p-12 text-sm text-white">Chargement de l’aperçu…</p>}</div></section></div>}
        </section>
      ) : activeSection === "calendar" ? <>
      <section id="xalette-week-planner" className={`relative overflow-hidden rounded-3xl border ${monthTheme.border} ${monthTheme.panel} shadow-sm`} aria-label="Calendrier éditorial hebdomadaire">
        <div className={`relative flex flex-col gap-4 border-b ${monthTheme.border} px-4 py-4 sm:px-6`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="hidden h-[96px] w-[96px] shrink-0 rounded-2xl border-2 border-white shadow-sm sm:block sticker-sprite" style={{ backgroundPosition: "0% 100%" }} role="img" aria-label="Sticker Xalette au travail" />
              <div>
                <div className={`flex items-center gap-2 ${monthTheme.accent}`}><CalendarDays className="h-5 w-5" /><span className="text-xs font-extrabold uppercase tracking-[0.16em]">ODC · Planning de contenu</span></div>
                <h2 className="mt-1 text-xl font-extrabold text-slate-900 sm:text-2xl">Planning de la semaine</h2>
                <p className="mt-1 text-sm font-medium text-slate-500">{format(weekStart, "d MMMM", { locale: fr })} – {format(weekEnd, "d MMMM yyyy", { locale: fr })}</p>
              </div>
            </div>
            <div className="no-print flex flex-wrap items-center gap-2">
              <button type="button" onClick={() => setWeekDate(new Date())} className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:border-slate-300">Aujourd’hui</button>
              <button type="button" aria-label="Semaine précédente" onClick={() => setWeekDate((date) => subWeeks(date, 1))} className="rounded-xl border border-slate-200 bg-white p-2 text-slate-700 hover:bg-white/70"><ChevronLeft className="h-4 w-4" /></button>
              <button type="button" aria-label="Semaine suivante" onClick={() => setWeekDate((date) => addWeeks(date, 1))} className="rounded-xl border border-slate-200 bg-white p-2 text-slate-700 hover:bg-white/70"><ChevronRight className="h-4 w-4" /></button>
              <button type="button" onClick={downloadWeeklyPlan} aria-label="Télécharger le planning au format PDF" className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-bold text-slate-700 hover:bg-white/70"><Download className="h-4 w-4" /><span>Télécharger PDF</span></button>
              <button type="button" onClick={() => openNewPost(weekDate)} className={`inline-flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-bold text-white shadow-sm ${monthTheme.button}`}><Plus className="h-4 w-4" /><span>Ajouter</span></button>
            </div>
          </div>
          <div className="no-print flex gap-1.5 overflow-x-auto pb-1" aria-label="Choisir un mois">
            {months.map((month) => (
              <button key={month.getMonth()} type="button" onClick={() => setWeekDate(month)} className={`shrink-0 rounded-full px-3 py-1.5 text-[11px] font-bold uppercase tracking-wide transition ${isSameMonth(month, weekDate) ? `${monthTheme.selected} text-white shadow-sm` : `bg-white/80 text-slate-500 ${monthTheme.soft}`}`}>
                {format(month, "MMM", { locale: fr })}
              </button>
            ))}
          </div>
          <div className="no-print flex items-center justify-between text-xs font-semibold text-slate-500 sm:hidden">
            <button type="button" onClick={() => setWeekDate((date) => subWeeks(date, 1))} className="inline-flex items-center gap-1"><ArrowLeft className="h-3.5 w-3.5" /> Semaine</button>
            <span>{format(weekStart, "d MMM", { locale: fr })} – {format(weekEnd, "d MMM yyyy", { locale: fr })}</span>
            <button type="button" onClick={() => setWeekDate((date) => addWeeks(date, 1))} className="inline-flex items-center gap-1">Semaine <ArrowRight className="h-3.5 w-3.5" /></button>
          </div>
        </div>

        <div className="relative p-3 sm:p-5">
          <div className="print-week-grid grid min-w-0 grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6">
            {days.map((day) => {
              const dayPosts = sortedPosts.filter((post) => isSameDay(new Date(`${post.date}T12:00:00`), day));
              return (
                <div key={dateInputValue(day)} className={`flex min-h-[220px] min-w-0 flex-col rounded-2xl border p-2.5 sm:min-h-[260px] ${isToday(day) ? `${monthTheme.border} ${monthTheme.panel} ring-1 ring-white` : "border-slate-100 bg-white/90"}`}>
                  <div className="mb-3 flex items-start justify-between gap-1 border-b border-slate-100 pb-2">
                    <div>
                      <p className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-slate-500">{format(day, "EEEE", { locale: fr })}</p>
                      <p className={`mt-0.5 text-lg font-black ${isToday(day) ? monthTheme.accent : "text-slate-800"}`}>{format(day, "d MMM", { locale: fr })}</p>
                    </div>
                    <button type="button" aria-label={`Ajouter une publication le ${format(day, "d MMMM", { locale: fr })}`} onClick={() => openNewPost(day)} className={`no-print rounded-lg p-1.5 text-slate-400 ${monthTheme.soft} ${monthTheme.accent}`}><Plus className="h-4 w-4" /></button>
                  </div>
                  <div className="flex flex-1 flex-col gap-2">
                    {dayPosts.map((post) => (
                      <article key={post.id} className={`group rounded-xl border p-2.5 shadow-sm ${CONTENT_COLORS[post.type] || CONTENT_COLORS.Autre}`}>
                        <div className="flex items-start justify-between gap-1">
                          <p className="text-[11px] font-extrabold leading-snug">{post.title}</p>
                          <div className="no-print -mr-1 -mt-1 flex items-center gap-0.5 opacity-100 sm:opacity-0 sm:group-hover:opacity-100">
                            <button type="button" onClick={() => editPost(post)} aria-label={`Modifier ${post.title}`} className="rounded p-1 text-slate-500 hover:bg-white/80 hover:text-slate-900"><Pencil className="h-3 w-3" /></button>
                            <button type="button" onClick={() => deletePost(post.id)} aria-label={`Supprimer ${post.title}`} className="rounded p-1 text-slate-400 hover:bg-white/70 hover:text-red-600"><X className="h-3 w-3" /></button>
                          </div>
                        </div>
                        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[10px] font-semibold">
                          <span className="inline-flex items-center gap-1"><Clock3 className="h-3 w-3" />{post.time}</span>
                          <span className={`rounded-full border px-1.5 py-0.5 ${PLATFORM_COLORS[post.platform] || PLATFORM_COLORS.Autre}`}>{post.platform}</span>
                        </div>
                        <label className="mt-2 block">
                          <span className="sr-only">Statut de {post.title}</span>
                          <select value={post.status} onChange={(event) => updatePostStatus(post.id, event.target.value)} className="w-full rounded-lg border border-black/10 bg-white/70 px-2 py-1 text-[10px] font-bold text-slate-700 outline-none focus:ring-2 focus:ring-orange-300">
                            {STATUS_OPTIONS.map((status) => <option key={status}>{status}</option>)}
                          </select>
                        </label>
                      </article>
                    ))}
                    {dayPosts.length === 0 && <button type="button" onClick={() => openNewPost(day)} className={`no-print flex min-h-20 flex-1 items-center justify-center rounded-xl border border-dashed border-slate-200 text-xs font-medium text-slate-400 transition ${monthTheme.soft} ${monthTheme.accent}`}>+ Ajouter un contenu</button>}
                  </div>
                </div>
              );
            })}
          </div>
          <div className="no-print mt-4 flex flex-wrap items-center gap-2 text-[11px] font-semibold text-slate-600">
            <span className="mr-1 text-slate-500">Types de contenu</span>
            {Object.entries(CONTENT_COLORS).filter(([type]) => type !== "Autre").map(([type, color]) => <span key={type} className={`rounded-full border px-2.5 py-1 ${color}`}>{type}</span>)}
          </div>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/80 bg-white/60 px-4 py-3">
            <div><p className={`text-xs font-extrabold uppercase tracking-wider ${monthTheme.accent}`}>L’humeur de la semaine</p><p className="mt-0.5 text-xs text-slate-500">Choisis le sticker qui résume l’énergie de l’équipe.</p></div>
            <div className="no-print flex items-center gap-1.5" role="group" aria-label="Humeur de la semaine">
              {WEEK_MOODS.map((mood) => <button key={mood.label} type="button" title={mood.label} aria-label={mood.label} aria-pressed={weekMood === mood.label} onClick={() => setSaved((current) => ({ ...current, moods: { ...current.moods, [dateInputValue(weekStart)]: current.moods?.[dateInputValue(weekStart)] === mood.label ? "" : mood.label } }))} className={`rounded-xl px-2 py-1 text-2xl transition hover:scale-110 ${weekMood === mood.label ? `${monthTheme.panel} ring-2 ring-white shadow-sm` : "grayscale opacity-70 hover:grayscale-0 hover:opacity-100"}`}>{mood.emoji}</button>)}
            </div>
            {weekMood && <p className="text-sm font-bold text-slate-700">{WEEK_MOODS.find((mood) => mood.label === weekMood)?.emoji} {weekMood}</p>}
            <div className="sticker-sprite hidden h-[96px] w-[96px] rounded-xl border-2 border-white shadow-sm sm:block" style={{ backgroundPosition: "100% 0%" }} role="img" aria-label="Sticker Xalette encourageant l’équipe" />
          </div>
          <p className="no-print mt-2 text-right text-[11px] text-slate-400">Pour créer le document, choisis « Enregistrer au format PDF » dans la fenêtre d’impression.</p>
        </div>
      </section>

      <section className="space-y-4 rounded-3xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5" aria-label="Bibliothèque des contenus">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div><p className="text-xs font-extrabold uppercase tracking-[0.14em] text-orange-600">Bibliothèque éditoriale</p><h2 className="mt-1 text-xl font-extrabold text-slate-900">Fichiers des publications</h2><p className="mt-1 text-sm text-slate-500">Dépose les visuels, vidéos et documents à utiliser dans tes publications.</p></div>
          <span className="w-fit rounded-full bg-orange-50 px-3 py-1 text-xs font-bold text-orange-700">Images, vidéos, PDF, Word ou PowerPoint · 25 Mo max.</span>
        </div>
        <form onSubmit={uploadContent} className="grid gap-3 rounded-2xl border border-dashed border-orange-200 bg-orange-50/40 p-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end">
          <label className="block text-xs font-bold text-slate-600">Nom du contenu <input value={contentTitle} onChange={(event) => setContentTitle(event.target.value)} placeholder="Ex. Visuel annonce atelier" maxLength={180} className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-normal outline-none focus:border-orange-400" /></label>
          <label className="block text-xs font-bold text-slate-600">Choisir un fichier <input id="xalette-content-file" type="file" accept="image/*,video/*,.pdf,.doc,.docx,.ppt,.pptx" onChange={(event) => { const file = event.target.files?.[0] || null; setContentFile(file); if (file && !contentTitle) setContentTitle(file.name.replace(/\.[^.]+$/, "")); }} className="mt-1.5 block w-full rounded-xl border border-slate-200 bg-white text-sm font-normal file:mr-3 file:border-0 file:bg-slate-100 file:px-3 file:py-2.5 file:text-xs file:font-bold" /></label>
          <button type="submit" disabled={!contentFile || uploadingContent} className="inline-flex items-center justify-center gap-2 rounded-xl bg-orange-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-orange-700 disabled:cursor-not-allowed disabled:opacity-50">{uploadingContent ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}{uploadingContent ? "Dépôt…" : "Déposer le fichier"}</button>
        </form>
        {contentsError && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{contentsError}</p>}
        {contentsLoading ? <p className="py-4 text-center text-sm text-slate-500">Chargement des contenus…</p> : contentAssets.length === 0 ? <p className="rounded-2xl border border-slate-100 bg-slate-50 px-4 py-5 text-center text-sm text-slate-500">Aucun fichier déposé pour le moment.</p> : (
          <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {contentAssets.map((asset) => <article key={asset.id} className="flex min-w-0 items-center justify-between gap-3 rounded-2xl border border-slate-100 bg-slate-50/60 p-3">
              <div className="flex min-w-0 items-center gap-3"><span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-orange-100 text-orange-700"><FileText className="h-5 w-5" /></span><div className="min-w-0"><p className="truncate text-sm font-bold text-slate-800">{asset.title}</p><p className="truncate text-xs text-slate-500" title={asset.filename}>{asset.filename} · {formatFileSize(asset.file_size)}</p><p className="font-mono text-[10px] font-semibold text-orange-700">{asset.reference}</p></div></div>
              <button type="button" onClick={() => downloadContent(asset)} aria-label={`Télécharger ${asset.title}`} className="shrink-0 rounded-xl border border-slate-200 bg-white p-2 text-slate-600 hover:border-orange-300 hover:text-orange-700"><Download className="h-4 w-4" /></button>
            </article>)}
          </div>
        )}
      </section>

      <div className="flex items-center gap-2 text-xs text-slate-500"><ChevronDown className="h-4 w-4" /> Tes publications sont enregistrées dans ce navigateur pour cette première étape.</div>
      </> : activeSection === "networks" ? (
        <section className="space-y-4" aria-label="Informations des réseaux sociaux">
          <div className="flex flex-wrap items-end justify-between gap-3 rounded-3xl border border-orange-100 bg-gradient-to-r from-orange-50 to-rose-50 p-5 sm:p-6">
            <div>
              <p className="text-xs font-extrabold uppercase tracking-[0.14em] text-orange-700">Espace de suivi</p>
              <h2 className="mt-1 text-2xl font-black text-slate-900">Mes réseaux</h2>
              <p className="mt-1 max-w-2xl text-sm text-slate-600">Rassemble ici les informations utiles, les taux connus et les engagements de chaque compte.</p>
            </div>
            <button type="button" onClick={() => editNetwork(emptyNetwork())} className="inline-flex items-center gap-2 rounded-xl bg-orange-600 px-4 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-orange-700"><Plus className="h-4 w-4" />Ajouter un réseau</button>
          </div>

          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {saved.networks.map((network) => (
              <article key={network.id} className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
                <div className="flex items-start justify-between gap-3 border-b border-slate-100 p-4">
                  <div className="flex items-center gap-3">
                    <span className={`flex h-11 w-11 items-center justify-center rounded-2xl ${PLATFORM_COLORS[network.name] || PLATFORM_COLORS.Autre}`}>
                      {network.name === "Instagram" ? <Instagram className="h-5 w-5" /> : network.name === "LinkedIn" ? <Linkedin className="h-5 w-5" /> : <UsersRound className="h-5 w-5" />}
                    </span>
                    <div><h3 className="font-extrabold text-slate-900">{network.name}</h3><p className="text-xs text-slate-500">{network.accountName || "Compte à renseigner"}</p></div>
                  </div>
                  <button type="button" onClick={() => editNetwork(network)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-bold text-slate-600 hover:border-orange-300 hover:text-orange-700">Modifier</button>
                </div>
                <div className="grid grid-cols-2 gap-3 p-4">
                  <div className="rounded-2xl bg-slate-50 p-3"><p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Abonnés</p><p className="mt-1 text-xl font-black text-slate-900">{network.followers ? Number(network.followers).toLocaleString("fr-FR") : "—"}</p></div>
                  <div className="rounded-2xl bg-orange-50 p-3"><p className="text-[10px] font-bold uppercase tracking-wider text-orange-700">Taux d’engagement</p><p className="mt-1 text-xl font-black text-slate-900">{network.engagementRate ? `${network.engagementRate}%` : "—"}</p></div>
                </div>
                <div className="space-y-3 px-4 pb-4">
                  {network.link ? <a href={network.link} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-xs font-bold text-orange-700 hover:underline"><ExternalLink className="h-3.5 w-3.5" />Ouvrir le profil</a> : <p className="text-xs text-slate-400">Lien du profil à ajouter</p>}
                  <div className="rounded-2xl border border-slate-100 p-3"><p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Engagements et notes</p><p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-slate-700">{network.commitments || "Ajoute ici les engagements ou informations à suivre."}</p></div>
                </div>
              </article>
            ))}
          </div>
          <p className="flex items-center gap-2 text-xs text-slate-500"><ChevronDown className="h-4 w-4" />Ces chiffres sont saisis manuellement pour le moment. La connexion automatique sera une étape à part.</p>
        </section>
      ) : activeSection === "presentations" ? (
        <section className="space-y-4" aria-label="Bibliothèque de présentations PowerPoint"><button type="button" onClick={() => setActiveSection("dashboard")} className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50">← Retour aux statistiques</button>
          <div className="flex flex-wrap items-end justify-between gap-3 rounded-3xl border border-orange-100 bg-gradient-to-r from-orange-50 to-amber-50 p-5 sm:p-6">
            <div>
              <p className="text-xs font-extrabold uppercase tracking-[0.14em] text-orange-700">Documents de travail</p>
              <h2 className="mt-1 text-2xl font-black text-slate-900">Bibliothèque PowerPoint</h2>
              <p className="mt-1 text-sm text-slate-600">Dépose un fichier .ppt ou .pptx : une référence lui sera attribuée automatiquement.</p>
            </div>
            <button type="button" onClick={() => { setPresentationFile(null); setPresentationTitle(""); setPresentationModalOpen(true); }} className="inline-flex items-center gap-2 rounded-xl bg-orange-600 px-4 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-orange-700"><Upload className="h-4 w-4" />Déposer un PowerPoint</button>
          </div>

          {presentationsError && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{presentationsError}</p>}
          {presentationsLoading ? (
            <div className="flex items-center justify-center gap-2 rounded-3xl border border-slate-200 bg-white py-12 text-sm font-semibold text-slate-500"><Loader2 className="h-5 w-5 animate-spin text-orange-500" />Chargement des fichiers…</div>
          ) : presentations.length === 0 ? (
            <div className="rounded-3xl border border-dashed border-orange-200 bg-white px-5 py-12 text-center">
              <FileText className="mx-auto h-10 w-10 text-orange-300" />
              <h3 className="mt-3 font-bold text-slate-800">Aucun PowerPoint pour le moment</h3>
              <p className="mt-1 text-sm text-slate-500">Le premier fichier déposé recevra une référence pour le retrouver facilement.</p>
            </div>
          ) : (
            <div className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
              <div className="hidden grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_auto_auto] items-center gap-4 border-b border-slate-100 bg-slate-50 px-5 py-3 text-[10px] font-extrabold uppercase tracking-wider text-slate-500 sm:grid">
                <span>Présentation / référence</span><span>Fichier</span><span>Déposé le</span><span>Action</span>
              </div>
              <div className="divide-y divide-slate-100">
                {presentations.map((presentation) => (
                  <article key={presentation.id} className="flex flex-col gap-3 px-4 py-4 sm:grid sm:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_auto_auto] sm:items-center sm:gap-4 sm:px-5">
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-orange-50 text-orange-600"><FileText className="h-5 w-5" /></span>
                      <div className="min-w-0"><p className="truncate font-bold text-slate-800">{presentation.title}</p><p className="mt-0.5 font-mono text-xs font-semibold text-orange-700">{presentation.reference}</p></div>
                    </div>
                    <div className="min-w-0 pl-[52px] sm:pl-0"><p className="truncate text-sm text-slate-700" title={presentation.filename}>{presentation.filename}</p><p className="text-xs text-slate-500">{formatFileSize(presentation.file_size)} · {presentation.uploader_name || "Équipe ODC"}</p></div>
                    <p className="pl-[52px] text-xs font-medium text-slate-500 sm:pl-0">{format(new Date(presentation.created_at), "dd/MM/yyyy", { locale: fr })}</p>
                    <button type="button" onClick={() => downloadPresentation(presentation)} className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700 hover:border-orange-300 hover:bg-orange-50 hover:text-orange-700"><Download className="h-4 w-4" />Télécharger</button>
                  </article>
                ))}
              </div>
            </div>
          )}
          <p className="text-xs text-slate-500">Les fichiers sont enregistrés dans la bibliothèque de l’équipe, accessibles aux membres de Xalette Space. Taille maximale : 25 Mo.</p>
        </section>
      ) : (
        <section className="space-y-4" aria-label="Tableau de bord des réseaux sociaux">
          <div className="flex flex-wrap items-end justify-between gap-3 rounded-3xl border border-orange-100 bg-gradient-to-r from-orange-50 via-rose-50 to-violet-50 p-5 sm:p-6">
            <div>
              <p className="text-xs font-extrabold uppercase tracking-[0.14em] text-orange-700">Exemple de présentation</p>
              <h2 className="mt-1 text-2xl font-black text-slate-900">Statistiques des réseaux</h2>
              <p className="mt-1 max-w-2xl text-sm text-slate-600">Un aperçu des indicateurs que l’on pourra suivre une fois les comptes connectés.</p>
            </div>
            <div className="flex flex-wrap items-center gap-2"><button type="button" onClick={() => setActiveSection("presentations")} className="inline-flex items-center gap-2 rounded-xl bg-orange-600 px-3 py-2 text-xs font-bold text-white hover:bg-orange-700"><FileText className="h-4 w-4"/>PowerPoints</button><span className="inline-flex items-center gap-2 rounded-full border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-800"><Sparkles className="h-3.5 w-3.5" />Données fictives · exemple seulement</span></div>
          </div>

          <div className="grid grid-cols-2 gap-3 xl:grid-cols-5">
            {[
              { label: "Publications / mois", value: demoTotals.publications, icon: FileText, color: "text-orange-600", bg: "bg-orange-50" },
              { label: "Abonnés", value: demoTotals.followers, icon: UsersRound, color: "text-orange-600", bg: "bg-orange-50" },
              { label: "Impressions / vues", value: demoTotals.impressions, icon: Eye, color: "text-violet-600", bg: "bg-violet-50" },
              { label: "Mentions", value: demoTotals.mentions, icon: MessageCircle, color: "text-sky-600", bg: "bg-sky-50" },
              { label: "Likes", value: demoTotals.likes, icon: Heart, color: "text-rose-600", bg: "bg-rose-50" },
            ].map(({ label, value, icon: Icon, color, bg }) => (
              <article key={label} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="flex items-center justify-between gap-2"><p className="text-xs font-bold text-slate-500">{label}</p><span className={`rounded-xl p-2 ${bg} ${color}`}><Icon className="h-4 w-4" /></span></div>
                <p className="mt-2 text-2xl font-black text-slate-900">{value.toLocaleString("fr-FR")}</p>
                <p className="mt-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">Total illustratif</p>
              </article>
            ))}
          </div>

          <section className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <div><p className="text-xs font-extrabold uppercase tracking-wider text-orange-600">Évolution mensuelle</p><h3 className="mt-1 text-lg font-extrabold text-slate-900">{selectedDemoMetric.label} · {selectedDemoNetwork.name}</h3></div>
              <div className="grid grid-cols-2 gap-2">
                <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Réseau<select value={demoNetworkName} onChange={(event) => setDemoNetworkName(event.target.value)} className="mt-1 block w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold normal-case tracking-normal text-slate-700">{DEMO_NETWORK_STATS.map((item) => <option key={item.name}>{item.name}</option>)}</select></label>
                <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Indicateur<select value={demoMetricKey} onChange={(event) => setDemoMetricKey(event.target.value)} className="mt-1 block w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold normal-case tracking-normal text-slate-700">{DEMO_METRICS.map((metric) => <option key={metric.key} value={metric.key}>{metric.label}</option>)}</select></label>
              </div>
            </div>
            <div className="mt-4 h-[280px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={demoChartData} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
                  <CartesianGrid stroke="#e2e8f0" strokeDasharray="4 4" vertical={false} />
                  <XAxis dataKey="month" tickLine={false} axisLine={false} tick={{ fill: "#64748b", fontSize: 12 }} />
                  <YAxis tickLine={false} axisLine={false} width={58} tick={{ fill: "#64748b", fontSize: 11 }} tickFormatter={(value) => value >= 1000 ? `${Math.round(value / 100) / 10}k` : value} />
                  <Tooltip formatter={(value) => [Number(value).toLocaleString("fr-FR"), selectedDemoMetric.label]} contentStyle={{ borderRadius: 12, borderColor: "#e2e8f0" }} />
                  <Bar dataKey="value" name={selectedDemoMetric.label} fill={selectedDemoMetric.color} radius={[7, 7, 0, 0]} maxBarSize={52} />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <p className="mt-2 text-xs text-slate-400">Valeurs inventées pour illustrer la maquette. La période affichée est fictive.</p>
          </section>

          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {DEMO_NETWORK_STATS.map((item) => (
              <button key={item.name} type="button" onClick={() => { setDemoNetworkName(item.name); setActiveSection("dashboard"); }} className={`rounded-2xl border bg-white p-4 text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md ${demoNetworkName === item.name ? "border-orange-300 ring-2 ring-orange-100" : "border-slate-200"}`}>
                <div className="flex items-center justify-between gap-2"><span className="font-extrabold text-slate-900">{item.name}</span><span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-bold text-emerald-700">{item.engagementRate}% engagement</span></div>
                <div className="mt-3 grid grid-cols-2 gap-3 text-sm"><span className="text-slate-500">Abonnés <b className="ml-1 text-slate-800">{item.followers.toLocaleString("fr-FR")}</b></span><span className="text-slate-500">Impressions <b className="ml-1 text-slate-800">{item.impressions.toLocaleString("fr-FR")}</b></span><span className="text-slate-500">Mentions <b className="ml-1 text-slate-800">{item.mentions}</b></span><span className="text-slate-500">Likes <b className="ml-1 text-slate-800">{item.likes.toLocaleString("fr-FR")}</b></span></div>
              </button>
            ))}
          </div>
          <section className="space-y-4 rounded-3xl border border-slate-200 bg-slate-50/70 p-4 sm:p-5" aria-label="Objectifs mensuels d’exemple">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
              <div><p className="text-xs font-extrabold uppercase tracking-wider text-orange-600">Objectifs mensuels</p><h3 className="mt-1 text-lg font-extrabold text-slate-900">Progression par réseau</h3><p className="mt-1 text-sm text-slate-500">Des exemples pour montrer le suivi de tes objectifs.</p></div>
              <span className="w-fit rounded-full bg-orange-100 px-3 py-1 text-xs font-bold text-orange-700">Mois fictif · exemple</span>
            </div>
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {DEMO_MONTHLY_OBJECTIVES.map((network) => (
                <article key={network.name} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                  <h4 className="font-extrabold text-slate-900">{network.name}</h4>
                  <div className="mt-4 space-y-4">
                    {network.objectives.map((objective) => <ProgressionObjectif key={objective.label} {...objective} />)}
                  </div>
                </article>
              ))}
            </div>
            <p className="text-xs text-slate-400">Les chiffres et les objectifs sont fictifs. Les vrais objectifs seront configurables lorsque nous ajouterons tes données.</p>
          </section>
          <p className="text-xs text-slate-500">Aucune de ces valeurs n’est liée à un vrai compte. Elles seront remplacées par des données autorisées lorsque la connexion des réseaux sera configurée.</p>
        </section>
      )}

      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-[100] flex items-start justify-center overflow-y-auto bg-slate-950/45 p-3 sm:items-center sm:p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) { setModalOpen(false); setEditingPostId(null); } }}>
          <section role="dialog" aria-modal="true" aria-labelledby="new-post-title" className="my-auto max-h-[calc(100dvh-1.5rem)] w-full max-w-lg overflow-y-auto rounded-3xl bg-white p-4 shadow-2xl sm:p-6">
            <div className="flex items-start justify-between gap-3">
              <div><p className="text-xs font-extrabold uppercase tracking-wider text-orange-600">Calendrier éditorial</p><h2 id="new-post-title" className="mt-1 text-xl font-black text-slate-900">{editingPostId ? "Modifier la publication" : "Ajouter une publication"}</h2></div>
              <button type="button" onClick={() => { setModalOpen(false); setEditingPostId(null); }} aria-label="Fermer" className="rounded-xl p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-800"><X className="h-5 w-5" /></button>
            </div>
            <form onSubmit={addPost} className="mt-5 space-y-3.5">
              <label className="block text-sm font-semibold text-slate-700">Sujet de la publication<input autoFocus required value={draft.title} onChange={(event) => setDraft((current) => ({ ...current, title: event.target.value }))} placeholder="Ex. Retour en images de l’atelier" className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2.5 font-normal outline-none focus:border-orange-400 focus:ring-2 focus:ring-orange-100" /></label>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="text-sm font-semibold text-slate-700">Date<input required type="date" value={draft.date} onChange={(event) => setDraft((current) => ({ ...current, date: event.target.value }))} className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2.5 font-normal outline-none focus:border-orange-400" /></label>
                <label className="text-sm font-semibold text-slate-700">Heure<input required type="time" value={draft.time} onChange={(event) => setDraft((current) => ({ ...current, time: event.target.value }))} className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2.5 font-normal outline-none focus:border-orange-400" /></label>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="text-sm font-semibold text-slate-700">Réseau<select value={draft.platform} onChange={(event) => setDraft((current) => ({ ...current, platform: event.target.value }))} className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 font-normal outline-none focus:border-orange-400">{["Instagram", "Facebook", "LinkedIn", "TikTok", "YouTube", "Autre"].map((platform) => <option key={platform}>{platform}</option>)}</select></label>
                <label className="text-sm font-semibold text-slate-700">Type<select value={draft.type} onChange={(event) => setDraft((current) => ({ ...current, type: event.target.value }))} className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 font-normal outline-none focus:border-orange-400">{["Image", "Vidéo", "Visuel", "Carrousel", "Story", "Autre"].map((type) => <option key={type}>{type}</option>)}</select></label>
              </div>
              <label className="block text-sm font-semibold text-slate-700">Statut<select value={draft.status} onChange={(event) => setDraft((current) => ({ ...current, status: event.target.value }))} className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 font-normal outline-none focus:border-orange-400">{STATUS_OPTIONS.map((status) => <option key={status}>{status}</option>)}</select></label>
              <div className="flex justify-end gap-2 pt-2"><button type="button" onClick={() => { setModalOpen(false); setEditingPostId(null); }} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50">Annuler</button><button type="submit" className={`rounded-xl px-4 py-2.5 text-sm font-bold text-white ${monthTheme.button}`}>{editingPostId ? "Enregistrer les modifications" : "Ajouter au calendrier"}</button></div>
            </form>
          </section>
        </div>
      )}

      {networkModalOpen && (
        <div className="fixed inset-0 z-[100] flex items-start justify-center overflow-y-auto bg-slate-950/45 p-3 sm:items-center sm:p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) setNetworkModalOpen(false); }}>
          <section role="dialog" aria-modal="true" aria-labelledby="network-title" className="my-auto max-h-[calc(100dvh-1.5rem)] w-full max-w-lg overflow-y-auto rounded-3xl bg-white p-4 shadow-2xl sm:p-6">
            <div className="flex items-start justify-between gap-3"><div><p className="text-xs font-extrabold uppercase tracking-wider text-orange-600">Fiche réseau</p><h2 id="network-title" className="mt-1 text-xl font-black text-slate-900">{networkDraft.id ? "Modifier le réseau" : "Ajouter un réseau"}</h2></div><button type="button" onClick={() => setNetworkModalOpen(false)} aria-label="Fermer" className="rounded-xl p-2 text-slate-400 hover:bg-slate-100"><X className="h-5 w-5" /></button></div>
            <form onSubmit={saveNetwork} className="mt-5 space-y-3.5">
              <label className="block text-sm font-semibold text-slate-700">Nom du réseau<input required list="xalette-network-names" value={networkDraft.name} onChange={(event) => setNetworkDraft((current) => ({ ...current, name: event.target.value }))} placeholder="Instagram, Facebook…" className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2.5 font-normal outline-none focus:border-orange-400" /><datalist id="xalette-network-names">{DEFAULT_NETWORKS.map((name) => <option key={name} value={name} />)}</datalist></label>
              <label className="block text-sm font-semibold text-slate-700">Nom du compte<input value={networkDraft.accountName} onChange={(event) => setNetworkDraft((current) => ({ ...current, accountName: event.target.value }))} placeholder="Ex. ODC Sénégal" className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2.5 font-normal outline-none focus:border-orange-400" /></label>
              <label className="block text-sm font-semibold text-slate-700">Lien du profil<input type="url" value={networkDraft.link} onChange={(event) => setNetworkDraft((current) => ({ ...current, link: event.target.value }))} placeholder="https://…" className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2.5 font-normal outline-none focus:border-orange-400" /></label>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2"><label className="text-sm font-semibold text-slate-700">Nombre d’abonnés<input type="number" min="0" value={networkDraft.followers} onChange={(event) => setNetworkDraft((current) => ({ ...current, followers: event.target.value }))} placeholder="0" className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2.5 font-normal outline-none focus:border-orange-400" /></label><label className="text-sm font-semibold text-slate-700">Taux d’engagement (%)<input type="number" min="0" max="100" step="0.01" value={networkDraft.engagementRate} onChange={(event) => setNetworkDraft((current) => ({ ...current, engagementRate: event.target.value }))} placeholder="0,00" className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2.5 font-normal outline-none focus:border-orange-400" /></label></div>
              <label className="block text-sm font-semibold text-slate-700">Engagements et notes<textarea rows="3" value={networkDraft.commitments} onChange={(event) => setNetworkDraft((current) => ({ ...current, commitments: event.target.value }))} placeholder="Ex. 3 publications par semaine, répondre aux commentaires…" className="mt-1.5 w-full resize-y rounded-xl border border-slate-200 px-3 py-2.5 font-normal outline-none focus:border-orange-400" /></label>
              <div className="flex justify-end gap-2 pt-2"><button type="button" onClick={() => setNetworkModalOpen(false)} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50">Annuler</button><button type="submit" className="rounded-xl bg-orange-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-orange-700">Enregistrer le réseau</button></div>
            </form>
          </section>
        </div>
      )}

      {presentationModalOpen && (
        <div className="fixed inset-0 z-[100] flex items-start justify-center overflow-y-auto bg-slate-950/45 p-3 sm:items-center sm:p-4" onMouseDown={(event) => { if (event.target === event.currentTarget && !uploadingPresentation) setPresentationModalOpen(false); }}>
          <section role="dialog" aria-modal="true" aria-labelledby="presentation-title" className="my-auto max-h-[calc(100dvh-1.5rem)] w-full max-w-lg overflow-y-auto rounded-3xl bg-white p-4 shadow-2xl sm:p-6">
            <div className="flex items-start justify-between gap-3"><div><p className="text-xs font-extrabold uppercase tracking-wider text-orange-600">Bibliothèque Xalette</p><h2 id="presentation-title" className="mt-1 text-xl font-black text-slate-900">Déposer un PowerPoint</h2></div><button type="button" disabled={uploadingPresentation} onClick={() => setPresentationModalOpen(false)} aria-label="Fermer" className="rounded-xl p-2 text-slate-400 hover:bg-slate-100 disabled:opacity-50"><X className="h-5 w-5" /></button></div>
            <form onSubmit={uploadPresentation} className="mt-5 space-y-4">
              <label className="block text-sm font-semibold text-slate-700">Titre de la présentation<input required maxLength={180} value={presentationTitle} onChange={(event) => setPresentationTitle(event.target.value)} placeholder="Ex. Plan de communication 2026" className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2.5 font-normal outline-none focus:border-orange-400" /></label>
              <label className="block cursor-pointer rounded-2xl border border-dashed border-orange-300 bg-orange-50/60 p-5 text-center transition hover:bg-orange-50">
                <Upload className="mx-auto h-7 w-7 text-orange-500" />
                <span className="mt-2 block text-sm font-bold text-slate-800">{presentationFile ? presentationFile.name : "Choisir un fichier PowerPoint"}</span>
                <span className="mt-1 block text-xs text-slate-500">Format .ppt ou .pptx · 25 Mo maximum</span>
                <input type="file" accept=".ppt,.pptx,application/vnd.ms-powerpoint,application/vnd.openxmlformats-officedocument.presentationml.presentation" onChange={(event) => choosePresentation(event.target.files?.[0])} className="sr-only" />
              </label>
              {presentationsError && <p role="alert" className="text-sm text-red-700">{presentationsError}</p>}
              <div className="flex justify-end gap-2 pt-1"><button type="button" disabled={uploadingPresentation} onClick={() => setPresentationModalOpen(false)} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50">Annuler</button><button type="submit" disabled={!presentationFile || !presentationTitle.trim() || uploadingPresentation} className="inline-flex items-center gap-2 rounded-xl bg-orange-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-orange-700 disabled:cursor-not-allowed disabled:opacity-50">{uploadingPresentation && <Loader2 className="h-4 w-4 animate-spin" />}{uploadingPresentation ? "Dépôt en cours…" : "Déposer et générer la référence"}</button></div>
            </form>
          </section>
        </div>
      )}

      <style>{`.sticker-sprite{background-image:url('/xalette/stickers-ede.jpeg');background-size:300% 200%;background-repeat:no-repeat;}.cm-social-float{animation:cmScatter 2.5s ease-in-out infinite;will-change:transform;}.cm-motivation{animation:cmGlow 2.8s ease-in-out infinite;}@keyframes cmScatter{0%,100%{transform:translate3d(0,0,0) rotate(-7deg) scale(1)}40%{transform:translate3d(3px,-12px,0) rotate(8deg) scale(1.08)}68%{transform:translate3d(-2px,4px,0) rotate(-3deg) scale(.96)}}@keyframes cmGlow{0%,100%{transform:translateY(0);box-shadow:0 2px 8px rgba(225,29,72,.08)}50%{transform:translateY(-3px);box-shadow:0 8px 20px rgba(225,29,72,.2)}}@media (prefers-reduced-motion:reduce){.cm-motivation,.cm-social-float{animation:none!important}}@media print{@page{size:landscape;margin:10mm}body *{visibility:hidden!important}#xalette-week-planner,#xalette-week-planner *{visibility:visible!important}#xalette-week-planner{position:absolute!important;inset:0!important;width:100%!important;max-width:none!important;overflow:visible!important;border:0!important;box-shadow:none!important;-webkit-print-color-adjust:exact!important;print-color-adjust:exact!important}#xalette-week-planner .overflow-x-auto{overflow:visible!important;padding:0!important}#xalette-week-planner .print-week-grid{min-width:0!important;grid-template-columns:repeat(6,minmax(0,1fr))!important;gap:6px!important}.no-print{display:none!important}}`}</style>
      </main>
    </div>
  );
}

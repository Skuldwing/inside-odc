import { Suspense, lazy } from "react";
import { Routes, Route, Navigate } from "react-router-dom";
import Layout from "./layout/Layout";
import Login from "./Login";
import SetPassword from "./pages/SetPassword";
import PageLoader from "./components/PageLoader";

import PrivateRoute from "./routes/PrivateRoute";
import { useAuth } from "./auth/useAuth";
import AdminRoute from "./routes/AdminRoute";
import SuperAdminRoute from "./routes/SuperAdminRoute";
import TeamOdcRoute from "./routes/TeamOdcRoute";

const Dashboard = lazy(() => import("./pages/Dashboard"));
const Activities = lazy(() => import("./pages/Activities"));
const Participants = lazy(() => import("./pages/Participants"));
const Campagnes = lazy(() => import("./pages/Campagnes"));
const Dispositifs = lazy(() => import("./pages/Dispositifs"));
const ModelesAttestation = lazy(() => import("./pages/ModelesAttestation"));
const Partenaires = lazy(() => import("./pages/Partenaires"));
const Budget = lazy(() => import("./pages/Budget"));
const Audience = lazy(() => import("./pages/Audience"));
const PartenaireDetail = lazy(() => import("./pages/PartenaireDetail"));
const Utilisateurs = lazy(() => import("./pages/Utilisateurs"));
const Formulaires = lazy(() => import("./pages/Formulaires"));
const FormulaireEditor = lazy(() => import("./pages/FormulaireEditor"));
const PublicForm = lazy(() => import("./pages/PublicForm"));
const CheckinPage = lazy(() => import("./pages/CheckinPage"));
const Verification = lazy(() => import("./pages/Verification"));
const MentionsLegales = lazy(() => import("./pages/MentionsLegales"));
const VoteJoin = lazy(() => import("./pages/VoteJoin"));
const VoteJury = lazy(() => import("./pages/VoteJury"));
const VoteGuestJoin = lazy(() => import("./pages/VoteGuestJoin"));
const VoteGuest = lazy(() => import("./pages/VoteGuest"));
const VoteProject = lazy(() => import("./pages/VoteProject"));
const Vote = lazy(() => import("./pages/Vote"));
const VoteConfig = lazy(() => import("./pages/VoteConfig"));
const VoteManage = lazy(() => import("./pages/VoteManage"));
const AuditLogs = lazy(() => import("./pages/AuditLogs"));
const Fiabilite = lazy(() => import("./pages/Fiabilite"));
const Mbootay = lazy(() => import("./pages/Mbootay"));
const Profil = lazy(() => import("./pages/Profil"));
const MbootayProjet = lazy(() => import("./pages/MbootayProjet"));
const CMXalette = lazy(() => import("./pages/CMXalette"));
const GOTO27 = lazy(() => import("./pages/GOTO27"));
const ActivityDetail = lazy(() => import("./pages/ActivityDetail"));
const ParticipantProfile = lazy(() => import("./pages/ParticipantProfile"));
const DroitImage = lazy(() => import("./pages/DroitImage"));
const DroitsImage = lazy(() => import("./pages/DroitsImage"));

/* La racine et les adresses inconnues : une personne connectee arrive sur
   son tableau de bord, un visiteur sur l'ecran de connexion. Il n'y a plus de
   page d'accueil publique ni d'espace beneficiaire : la plateforme est un
   outil de travail, reserve a l'equipe, aux partenaires et aux coachs. */
function Aiguillage() {
  const { isAuthenticated, authReady } = useAuth();
  if (!authReady) return <PageLoader />;
  return <Navigate to={isAuthenticated ? "/dashboard" : "/login"} replace />;
}

/* GOTO27 : admins d'office, partenaires et coachs selon le choix fait sur leur fiche
   utilisateur. Le garde évite une page vide ; la vraie protection est au
   serveur, qui relit le choix à chaque requête. */
function GOTO27Route({ children }) {
  const { isAuthenticated, authReady, hasGoto27 } = useAuth();
  if (!authReady) return <PageLoader label="Vérification des accès…" />;
  if (!isAuthenticated) return <Navigate to="/login" replace />;
  if (!hasGoto27) return <Navigate to="/dashboard" replace />;
  return children;
}

export default function App() {
  return (
    <Routes>
      {/* ===== PUBLIC ===== */}
      <Route path="/login" element={<Login />} />
      <Route path="/set-password" element={<SetPassword />} />
      {/* Droit à l'image : public, sans compte — on signe sur son téléphone
          en scannant le QR code affiché à l'événement. */}
      <Route
        path="/droit-image"
        element={
          <Suspense fallback={<PageLoader />}>
            <DroitImage />
          </Suspense>
        }
      />
      <Route
        path="/f/:slug"
        element={
          <Suspense fallback={<PageLoader />}>
            <PublicForm />
          </Suspense>
        }
      />
      {/* Contre-vérification : réponse d'un bénéficiaire, protégée par son jeton. */}
      <Route
        path="/verification/:jeton"
        element={
          <Suspense fallback={<PageLoader />}>
            <Verification />
          </Suspense>
        }
      />
      <Route
        path="/checkin/:activityId"
        element={
          <Suspense fallback={<PageLoader />}>
            <CheckinPage />
          </Suspense>
        }
      />
      <Route
        path="/vote/join/:sessionId"
        element={
          <Suspense fallback={<PageLoader />}>
            <VoteJoin />
          </Suspense>
        }
      />
      <Route
        path="/vote/jury/:sessionId"
        element={
          <Suspense fallback={<PageLoader />}>
            <VoteJury />
          </Suspense>
        }
      />
      <Route
        path="/vote/guest-join/:sessionId"
        element={
          <Suspense fallback={<PageLoader />}>
            <VoteGuestJoin />
          </Suspense>
        }
      />
      <Route
        path="/vote/guest/:sessionId"
        element={
          <Suspense fallback={<PageLoader />}>
            <VoteGuest />
          </Suspense>
        }
      />
      <Route
        path="/vote/project/:sessionId"
        element={
          <Suspense fallback={<PageLoader />}>
            <VoteProject />
          </Suspense>
        }
      />

      {/* La racine n'affiche rien par elle-meme : elle aiguille vers la
          connexion ou le tableau de bord. */}
      <Route path="/" element={<Aiguillage />} />

      {/* Publique, et volontairement atteignable sans compte : c'est la page
          qui permet a un tiers — un destinataire, un service de conformite —
          de verifier qui edite ce site. */}
      <Route
        path="/mentions-legales"
        element={
          <Suspense fallback={<PageLoader />}>
            <MentionsLegales />
          </Suspense>
        }
      />

      {/* ===== PROTECTED APP =====
          Route sans chemin propre : « / » est tenu par l'aiguillage ci-dessus.
          Ses enfants portent des chemins relatifs, qui se resolvent donc a la
          racine. */}
      <Route
        element={
          <PrivateRoute>
            <Layout />
          </PrivateRoute>
        }
      >
        <Route
          path="dashboard"
          element={
            <Suspense fallback={<PageLoader />}>
              <Dashboard />
            </Suspense>
          }
        />
        <Route
          path="activities"
          element={
            <Suspense fallback={<PageLoader />}>
              <Activities />
            </Suspense>
          }
        />
        <Route
          path="activities/:id"
          element={
            <Suspense fallback={<PageLoader />}>
              <ActivityDetail />
            </Suspense>
          }
        />
        <Route
          path="participants"
          element={
            <Suspense fallback={<PageLoader />}>
              <Participants />
            </Suspense>
          }
        />
        <Route
          path="participants/:id"
          element={
            <Suspense fallback={<PageLoader />}>
              <ParticipantProfile />
            </Suspense>
          }
        />
        {/* L'assiduité est devenue un onglet de Participants. L'ancienne
            adresse y mène : un lien noté ou un favori ne doit pas tomber sur
            une page inconnue. */}
        <Route path="assiduite" element={<Navigate to="/participants?vue=assiduite" replace />} />
        <Route
          path="profil"
          element={
            <Suspense fallback={<PageLoader />}>
              <Profil />
            </Suspense>
          }
        />

        {/* ===== ESPACE EQUIPE ODC ===== */}
        <Route
          path="droits-image"
          element={
            <TeamOdcRoute>
              <Suspense fallback={<PageLoader />}>
                <DroitsImage />
              </Suspense>
            </TeamOdcRoute>
          }
        />
        <Route
          path="mbootay"
          element={
            <TeamOdcRoute>
              <Suspense fallback={<PageLoader />}>
                <Mbootay />
              </Suspense>
            </TeamOdcRoute>
          }
        />
        <Route
          path="mbootay/:id"
          element={
            <TeamOdcRoute>
              <Suspense fallback={<PageLoader />}>
                <MbootayProjet />
              </Suspense>
            </TeamOdcRoute>
          }
        />
        <Route
          path="cm-xalette"
          element={
            <TeamOdcRoute>
              <Suspense fallback={<PageLoader />}>
                <CMXalette />
              </Suspense>
            </TeamOdcRoute>
          }
        />
        <Route
          path="goto27"
          element={
            <GOTO27Route>
              <Suspense fallback={<PageLoader />}>
                <GOTO27 />
              </Suspense>
            </GOTO27Route>
          }
        />

        {/* ===== ADMIN ONLY ===== */}
        <Route
          path="campagnes"
          element={
            <AdminRoute>
              <Suspense fallback={<PageLoader />}>
                <Campagnes />
              </Suspense>
            </AdminRoute>
          }
        />
        <Route
          path="dispositifs"
          element={
            <AdminRoute>
              <Suspense fallback={<PageLoader />}>
                <Dispositifs />
              </Suspense>
            </AdminRoute>
          }
        />
        <Route
          path="modeles-attestation"
          element={
            <AdminRoute>
              <Suspense fallback={<PageLoader />}>
                <ModelesAttestation />
              </Suspense>
            </AdminRoute>
          }
        />
        {/* Reserve aux Admin + : le garde evite d'afficher une page vide, la
            vraie protection est au serveur. */}
        <Route
          path="budget"
          element={
            <SuperAdminRoute>
              <Suspense fallback={<PageLoader />}>
                <Budget />
              </Suspense>
            </SuperAdminRoute>
          }
        />
        {/* Le trafic du site, lui aussi reserve aux Admin +. */}
        <Route
          path="audience"
          element={
            <SuperAdminRoute>
              <Suspense fallback={<PageLoader />}>
                <Audience />
              </Suspense>
            </SuperAdminRoute>
          }
        />
        <Route
          path="partenaires"
          element={
            <AdminRoute>
              <Suspense fallback={<PageLoader />}>
                <Partenaires />
              </Suspense>
            </AdminRoute>
          }
        />
        <Route
          path="partenaires/:id"
          element={
            <AdminRoute>
              <Suspense fallback={<PageLoader />}>
                <PartenaireDetail />
              </Suspense>
            </AdminRoute>
          }
        />
        <Route
          path="utilisateurs"
          element={
            <AdminRoute>
              <Suspense fallback={<PageLoader />}>
                <Utilisateurs />
              </Suspense>
            </AdminRoute>
          }
        />
        <Route
          path="formulaires"
          element={
            <AdminRoute>
              <Suspense fallback={<PageLoader />}>
                <Formulaires />
              </Suspense>
            </AdminRoute>
          }
        />
        <Route
          path="formulaires/new"
          element={
            <AdminRoute>
              <Suspense fallback={<PageLoader />}>
                <FormulaireEditor />
              </Suspense>
            </AdminRoute>
          }
        />
        <Route
          path="formulaires/:id/edit"
          element={
            <AdminRoute>
              <Suspense fallback={<PageLoader />}>
                <FormulaireEditor />
              </Suspense>
            </AdminRoute>
          }
        />
        <Route
          path="vote"
          element={
            <AdminRoute>
              <Suspense fallback={<PageLoader />}>
                <Vote />
              </Suspense>
            </AdminRoute>
          }
        />
        <Route
          path="vote/:id"
          element={
            <AdminRoute>
              <Suspense fallback={<PageLoader />}>
                <VoteConfig />
              </Suspense>
            </AdminRoute>
          }
        />
        <Route
          path="vote/:id/manage"
          element={
            <AdminRoute>
              <Suspense fallback={<PageLoader />}>
                <VoteManage />
              </Suspense>
            </AdminRoute>
          }
        />
        <Route
          path="audit"
          element={
            <AdminRoute>
              <Suspense fallback={<PageLoader />}>
                <AuditLogs />
              </Suspense>
            </AdminRoute>
          }
        />
        <Route
          path="fiabilite"
          element={
            <AdminRoute>
              <Suspense fallback={<PageLoader />}>
                <Fiabilite />
              </Suspense>
            </AdminRoute>
          }
        />

      </Route>

      {/* Adresse inconnue — dont l'ancien espace des beneficiaires (/espace) :
          meme aiguillage que la racine. */}
      <Route path="*" element={<Aiguillage />} />
    </Routes>
  );
}

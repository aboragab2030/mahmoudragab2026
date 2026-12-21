import { getApp, getApps, initializeApp } from "firebase/app";
import { getAuth } from "firebase/auth";
import {
  collection,
  deleteDoc,
  doc,
  getDocFromServer,
  getDocs,
  getFirestore,
  initializeFirestore,
  query,
  serverTimestamp,
  setDoc,
  where,
  type Firestore,
} from "firebase/firestore";
import firebaseConfig from "../../firebase-applet-config.json";

export const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(app);

function initFirestoreDb(): Firestore {
  try {
    return initializeFirestore(
      app,
      {
        experimentalForceLongPolling: true,
        ignoreUndefinedProperties: true,
      },
      firebaseConfig.firestoreDatabaseId,
    );
  } catch {
    return getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }
}

export const db = initFirestoreDb();

export enum OperationType {
  CREATE = "create",
  UPDATE = "update",
  DELETE = "delete",
  LIST = "list",
  GET = "get",
  WRITE = "write",
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const currentUser = auth.currentUser;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: currentUser?.uid,
      email: currentUser?.email,
      emailVerified: currentUser?.emailVerified,
      isAnonymous: currentUser?.isAnonymous,
      tenantId: currentUser?.tenantId,
      providerInfo:
        currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error("Firestore Error: ", JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

let connectionTested = false;

export async function testConnection(): Promise<void> {
  if (typeof window === "undefined" || connectionTested) return;
  if (typeof navigator !== "undefined" && navigator.onLine === false) return;
  connectionTested = true;
  try {
    await getDocFromServer(doc(db, "test", "connection"));
  } catch (error) {
    const code =
      typeof error === "object" && error !== null && "code" in error
        ? String((error as { code?: unknown }).code || "")
        : "";
    const msg = error instanceof Error ? error.message : String(error);
    if (msg.includes("the client is offline") || code === "unavailable") {
      console.warn("Firestore backend is temporarily unavailable; operating offline until reconnected.");
    }
  }
}

export async function syncFirebaseUserProfile(params: {
  uid: string;
  email: string;
  displayName: string;
}): Promise<void> {
  const path = `users/${params.uid}`;
  try {
    const cleanUid = params.uid.trim().slice(0, 128);
    const cleanEmail = params.email.trim().slice(0, 254);
    const cleanDisplayName = (params.displayName.trim() || cleanEmail).slice(0, 120);
    await setDoc(
      doc(db, "users", cleanUid),
      {
        uid: cleanUid,
        email: cleanEmail,
        displayName: cleanDisplayName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
      { merge: true },
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function listStaffBookmarks(ownerId: string) {
  const path = "staff_bookmarks";
  try {
    const q = query(collection(db, path), where("ownerId", "==", ownerId));
    const snapshot = await getDocs(q);
    return snapshot.docs.map((item) => ({ id: item.id, ...item.data() }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveStaffBookmark(params: {
  id: string;
  ownerId: string;
  title: string;
  targetTab: string;
  note?: string;
}): Promise<void> {
  const path = `staff_bookmarks/${params.id}`;
  try {
    const payload: Record<string, unknown> = {
      ownerId: params.ownerId.trim().slice(0, 128),
      title: params.title.trim().slice(0, 160),
      targetTab: params.targetTab.trim().slice(0, 64),
      status: "active",
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (params.note && params.note.trim()) {
      payload.note = params.note.trim().slice(0, 500);
    }
    await setDoc(doc(db, "staff_bookmarks", params.id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteStaffBookmark(id: string): Promise<void> {
  const path = `staff_bookmarks/${id}`;
  try {
    await deleteDoc(doc(db, "staff_bookmarks", id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

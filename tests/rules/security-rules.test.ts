/**
 * Pruebas de las reglas de Firestore y Storage contra el Emulator Suite.
 * Correr con: npm run test:rules
 *
 * Usa el SDK normal con `mockUserToken` (lo mismo que hace
 * @firebase/rules-unit-testing, que exige Node 24).
 */
import { deleteApp, initializeApp, type FirebaseApp } from "firebase/app";
import {
  collection,
  connectFirestoreEmulator,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  query,
  setDoc,
  terminate,
  where,
} from "firebase/firestore";
import { connectStorageEmulator, getBytes, getStorage, ref, uploadBytes } from "firebase/storage";
import { afterAll, describe, expect, it } from "vitest";

const PROJECT_ID = "demo-que-me-pongo";
const [firestoreHost, firestorePort] = (process.env.FIRESTORE_EMULATOR_HOST ?? "127.0.0.1:8080").split(":");
const [storageHost, storagePort] = (process.env.FIREBASE_STORAGE_EMULATOR_HOST ?? "127.0.0.1:9199").split(":");

const apps: FirebaseApp[] = [];

function clientFor(uid: string | null) {
  const app = initializeApp(
    { projectId: PROJECT_ID, apiKey: "demo-key", storageBucket: `${PROJECT_ID}.appspot.com` },
    `app-${uid ?? "anon"}-${apps.length}`,
  );
  apps.push(app);
  const token = uid ? { mockUserToken: { sub: uid, user_id: uid } } : undefined;
  const db = getFirestore(app);
  connectFirestoreEmulator(db, firestoreHost, Number(firestorePort), token);
  const storage = getStorage(app);
  connectStorageEmulator(storage, storageHost, Number(storagePort), token);
  return { db, storage };
}

afterAll(async () => {
  await Promise.all(
    apps.map(async (app) => {
      await terminate(getFirestore(app));
      await deleteApp(app);
    }),
  );
});

const alice = clientFor("alice");
const bob = clientFor("bob");
const anon = clientFor(null);

describe("Firestore", () => {
  it("el dueño puede crear y leer su perfil", async () => {
    await setDoc(doc(alice.db, "users/alice"), { displayName: "Alice" });
    const snapshot = await getDoc(doc(alice.db, "users/alice"));
    expect(snapshot.data()?.displayName).toBe("Alice");
  });

  it("otro usuario no puede leer ni escribir ese perfil", async () => {
    await expect(getDoc(doc(bob.db, "users/alice"))).rejects.toMatchObject({ code: "permission-denied" });
    await expect(setDoc(doc(bob.db, "users/alice"), { displayName: "Bob" })).rejects.toMatchObject({
      code: "permission-denied",
    });
  });

  it("sin sesión no se puede leer nada", async () => {
    await expect(getDoc(doc(anon.db, "users/alice"))).rejects.toMatchObject({ code: "permission-denied" });
  });

  it("el dueño puede usar las subcolecciones permitidas", async () => {
    await setDoc(doc(alice.db, "users/alice/garments/g1"), { name: "Playera negra" });
    const snapshot = await getDoc(doc(alice.db, "users/alice/garments/g1"));
    expect(snapshot.exists()).toBe(true);
  });

  it("rechaza subcolecciones que no están en la lista", async () => {
    await expect(setDoc(doc(alice.db, "users/alice/secretos/s1"), { x: 1 })).rejects.toMatchObject({
      code: "permission-denied",
    });
  });

  it("otro usuario no puede leer las prendas ajenas", async () => {
    await expect(getDoc(doc(bob.db, "users/alice/garments/g1"))).rejects.toMatchObject({
      code: "permission-denied",
    });
  });
});

describe("Links para compartir (shares)", () => {
  const garmentShare = {
    ownerUid: "alice",
    kind: "garment",
    refId: "g1",
    title: "Playera negra",
    garment: { type: "playera", photos: [{ url: "u", thumbUrl: "t", width: 1, height: 1 }] },
    outfit: null,
  };

  it("el dueño crea el link y cualquiera lo lee por su id, aun sin sesión", async () => {
    await setDoc(doc(alice.db, "shares/s1"), garmentShare);
    expect((await getDoc(doc(anon.db, "shares/s1"))).data()?.title).toBe("Playera negra");
    expect((await getDoc(doc(bob.db, "shares/s1"))).exists()).toBe(true);
  });

  it("nadie puede listar los links ajenos; el dueño sí ve los suyos", async () => {
    await expect(getDocs(collection(anon.db, "shares"))).rejects.toMatchObject({ code: "permission-denied" });
    await expect(getDocs(query(collection(bob.db, "shares"), where("ownerUid", "==", "alice")))).rejects.toMatchObject({
      code: "permission-denied",
    });
    const own = await getDocs(query(collection(alice.db, "shares"), where("ownerUid", "==", "alice"), where("refId", "==", "g1")));
    expect(own.size).toBe(1);
  });

  it("no se puede crear un link a nombre de otro ni con campos de más", async () => {
    await expect(setDoc(doc(bob.db, "shares/s2"), garmentShare)).rejects.toMatchObject({ code: "permission-denied" });
    await expect(setDoc(doc(alice.db, "shares/s3"), { ...garmentShare, priceMXN: 450 })).rejects.toMatchObject({
      code: "permission-denied",
    });
    await expect(setDoc(doc(anon.db, "shares/s4"), garmentShare)).rejects.toMatchObject({ code: "permission-denied" });
  });

  it("solo el dueño lo actualiza o lo borra", async () => {
    await expect(setDoc(doc(bob.db, "shares/s1"), { ...garmentShare, ownerUid: "bob" })).rejects.toMatchObject({
      code: "permission-denied",
    });
    await expect(deleteDoc(doc(bob.db, "shares/s1"))).rejects.toMatchObject({ code: "permission-denied" });
    await setDoc(doc(alice.db, "shares/s1"), { ...garmentShare, title: "Playera negra lisa" });
    await deleteDoc(doc(alice.db, "shares/s1"));
    expect((await getDoc(doc(anon.db, "shares/s1"))).exists()).toBe(false);
  });
});

describe("Storage", () => {
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);

  it("el dueño puede subir y leer una imagen", async () => {
    const path = "users/alice/garments/g1/main.jpg";
    await uploadBytes(ref(alice.storage, path), jpeg, { contentType: "image/jpeg" });
    const bytes = await getBytes(ref(alice.storage, path));
    expect(bytes.byteLength).toBe(jpeg.byteLength);
  });

  it("otro usuario no puede leer la imagen", async () => {
    await expect(getBytes(ref(bob.storage, "users/alice/garments/g1/main.jpg"))).rejects.toMatchObject({
      code: "storage/unauthorized",
    });
  });

  it("rechaza archivos que no son imagen", async () => {
    await expect(
      uploadBytes(ref(alice.storage, "users/alice/uploads/notas.txt"), new TextEncoder().encode("hola"), {
        contentType: "text/plain",
      }),
    ).rejects.toMatchObject({ code: "storage/unauthorized" });
  });

  it("rechaza imágenes de 5 MB o más", async () => {
    const big = new Uint8Array(5 * 1024 * 1024);
    await expect(
      uploadBytes(ref(alice.storage, "users/alice/uploads/grande.jpg"), big, { contentType: "image/jpeg" }),
    ).rejects.toMatchObject({ code: "storage/unauthorized" });
  });

  it("no se puede escribir en la carpeta de otro usuario", async () => {
    await expect(
      uploadBytes(ref(bob.storage, "users/alice/uploads/intruso.jpg"), jpeg, { contentType: "image/jpeg" }),
    ).rejects.toMatchObject({ code: "storage/unauthorized" });
  });
});

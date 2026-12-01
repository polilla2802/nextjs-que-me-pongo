/**
 * Pruebas de las reglas de Firestore y Storage contra el Emulator Suite.
 * Correr con: npm run test:rules
 *
 * Usa el SDK normal con `mockUserToken` (lo mismo que hace
 * @firebase/rules-unit-testing, que exige Node 24).
 */
import { deleteApp, initializeApp, type FirebaseApp } from "firebase/app";
import { connectFirestoreEmulator, doc, getDoc, getFirestore, setDoc, terminate } from "firebase/firestore";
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

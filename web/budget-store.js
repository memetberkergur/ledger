import { applyChange } from "./budget-changes.js?v=1.0.2";

import { reconcileInstallments } from "./installments.js?v=1.0.2";

const emptyBudget = () => ({ profile: {}, entries: [], payments: [], cardMonths: [], closedMonths: {} });
const KEY = "current";
let connection;

function database() {
  if (!connection) {
    connection = new Promise((resolve, reject) => {
      const request = indexedDB.open("ledger-budget", 1);
      request.onupgradeneeded = () => request.result.createObjectStore("budget");
      request.onsuccess = () => {
        request.result.onversionchange = () => {
          request.result.close();
          connection = undefined;
        };
        resolve(request.result);
      };
      request.onerror = () => reject(request.error);
    }).catch(error => {
      connection = undefined;
      throw error;
    });
  }
  return connection;
}

export async function loadBudget() {
  const db = await database();
  return new Promise((resolve, reject) => {
    const request = db.transaction("budget").objectStore("budget").get(KEY);
    request.onsuccess = () => resolve(request.result || emptyBudget());
    request.onerror = () => reject(request.error);
  }).then(reconcileInstallments);
}

export async function changeBudget(action, data) {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("budget", "readwrite");
    const store = tx.objectStore("budget");
    const request = store.get(KEY);
    let budget;
    let failure;
    request.onsuccess = () => {
      try {
        budget = reconcileInstallments(request.result || emptyBudget());
        applyChange(budget, action, data);
        store.put(budget, KEY);
      } catch (error) {
        failure = error;
        tx.abort();
      }
    };
    tx.oncomplete = () => resolve(budget);
    tx.onabort = () => reject(failure || tx.error || new Error("Kayıt yapılamadı."));
  });
}

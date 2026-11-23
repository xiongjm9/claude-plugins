/**
 * dsh-workspace-recency — browser half.
 *
 * Served as a classic script. The host only materializes bundles that register
 * a factory through window.__ModuleLoader__; an ESM `export` is a syntax error
 * in that script and the sort never runs.
 *
 * "Last updated" already sorts sessions inside a folder. This patches the
 * workspace list snapshot so the folders themselves follow the newest session
 * updatedAt in each folder. Manual mode keeps the host drag order. Dragging a
 * folder freezes that recency order into the host, then switches to Manual.
 */
window.__ModuleLoader__.load({
  id: "dsh-workspace-recency",
  factory: () => {
    var module = { exports: {} };
    var exports = module.exports;

    function service(ctx, name) {
      if (ctx && typeof ctx.get === "function") {
        try {
          var value = ctx.get(name);
          if (value) return value;
        } catch (err) { /* service not ready */ }
      }
      return ctx ? ctx[name] : undefined;
    }

    function sessionStamp(summary) {
      var updatedAt = summary && summary.updatedAt;
      return typeof updatedAt === "number" && updatedAt > 0 ? updatedAt : 0;
    }

    function workspaceRecency(workspace, byId) {
      var max = 0;
      var ids = workspace && workspace.sessionIds ? workspace.sessionIds : [];
      for (var i = 0; i < ids.length; i++) {
        var stamp = sessionStamp(byId[ids[i]]);
        if (stamp > max) max = stamp;
      }
      return max;
    }

    function sortWorkspaces(items, byId) {
      return items
        .map(function (ws, index) {
          return { ws: ws, index: index, recency: workspaceRecency(ws, byId) };
        })
        .sort(function (a, b) {
          return b.recency - a.recency || a.index - b.index;
        })
        .map(function (row) { return row.ws; });
    }

    function sameIds(left, right) {
      if (left === right) return true;
      if (!left || !right || left.length !== right.length) return false;
      for (var i = 0; i < left.length; i++) {
        if (left[i] && right[i] && left[i].workspaceId !== right[i].workspaceId) return false;
      }
      return true;
    }

    function recencySessionIds(ids, byId) {
      return (ids || [])
        .map(function (id, index) {
          return { id: id, index: index, stamp: sessionStamp(byId[id]) };
        })
        .sort(function (a, b) { return b.stamp - a.stamp || a.index - b.index; })
        .map(function (row) { return row.id; });
    }

    exports.inject = ["workspaces", "sessions", "slots"];

    exports.apply = function (ctx) {
      var workspaces = service(ctx, "workspaces");
      var sessions = service(ctx, "sessions");
      var slots = service(ctx, "slots");
      var list = workspaces && workspaces.list;
      var sessionList = sessions && sessions.list;
      if (!list || typeof list.getSnapshot !== "function" || !sessionList || !slots || typeof slots.register !== "function") return;

      var origGetSnapshot = list.getSnapshot.bind(list);
      var origInsertBefore = typeof workspaces.insertBefore === "function"
        ? workspaces.insertBefore.bind(workspaces)
        : null;
      var origSubscribe = typeof list.subscribe === "function" ? list.subscribe.bind(list) : null;
      var origSlotsRegister = slots.register.bind(slots);
      var origSlotsSubscribe = typeof slots.subscribe === "function" ? slots.subscribe.bind(slots) : null;

      var viewStore = null;
      var freezingOrder = false;
      var notifying = false;
      var cache = null;
      var subscribers = new Set();
      var lastNotifyKey = "";
      var stopped = false;

      function sessionById() {
        try {
          var snap = sessionList.getSnapshot();
          return snap && snap.byId ? snap.byId : {};
        } catch (err) {
          return {};
        }
      }

      function viewInstance() {
        if (!viewStore) return null;
        try {
          var inst = typeof viewStore.create === "function" ? viewStore.create() : viewStore;
          return inst || null;
        } catch (err) {
          return null;
        }
      }

      function viewState() {
        var inst = viewInstance();
        if (!inst) return null;
        try {
          if (typeof inst.getSnapshot === "function") return inst.getSnapshot();
          if (typeof inst.getState === "function") return inst.getState();
        } catch (err) {
          return null;
        }
        return inst;
      }

      function getOrderBy() {
        var state = viewState();
        return state && typeof state.orderBy === "string" ? state.orderBy : null;
      }

      function project(snap) {
        if (!snap || getOrderBy() !== "updated" || !Array.isArray(snap.items) || snap.items.length < 2) {
          return snap;
        }
        var items = sortWorkspaces(snap.items, sessionById());
        if (sameIds(items, snap.items)) return snap;
        var key = items.map(function (ws) { return ws.workspaceId; }).join("\0");
        if (cache && cache.base === snap && cache.key === key) return cache.value;
        var value = {};
        for (var name in snap) value[name] = snap[name];
        value.items = items;
        cache = { base: snap, key: key, value: value };
        return value;
      }

      list.getSnapshot = function () {
        return project(origGetSnapshot());
      };

      if (origSubscribe) {
        list.subscribe = function (listener) {
          if (typeof listener !== "function") return origSubscribe(listener);
          subscribers.add(listener);
          var dispose = origSubscribe(listener);
          return function () {
            subscribers.delete(listener);
            if (typeof dispose === "function") dispose();
          };
        };
      }

      function orderKey() {
        var snap = list.getSnapshot();
        var ids = snap && snap.items ? snap.items.map(function (ws) { return ws.workspaceId; }).join(",") : "";
        return (getOrderBy() || "") + "|" + ids;
      }

      function notifyIfOrderChanged() {
        if (stopped || notifying) return;
        var key = orderKey();
        if (key === lastNotifyKey) return;
        lastNotifyKey = key;
        notifying = true;
        try {
          subscribers.forEach(function (listener) {
            try { listener(); } catch (err) {
              console.warn("[dsh-workspace-recency] listener failed", err);
            }
          });
        } finally {
          notifying = false;
        }
      }

      function bindViewStore(handle) {
        if (!handle || handle === viewStore) return;
        if (typeof handle.create !== "function" && typeof handle.getSnapshot !== "function") return;
        viewStore = handle;
        var inst = viewInstance();
        if (inst && typeof inst.subscribe === "function") {
          try {
            inst.subscribe(function () { notifyIfOrderChanged(); });
          } catch (err) {
            console.warn("[dsh-workspace-recency] view store subscribe failed", err);
          }
        }
        notifyIfOrderChanged();
      }

      function captureStore(entry) {
        var options = entry && entry.options;
        var handle = (entry && entry.store)
          || (options && options.store)
          || (entry && entry.definition && entry.definition.store);
        if (handle) bindViewStore(handle);
      }

      function scanRegisteredStore() {
        if (typeof slots.entries !== "function") return;
        var entries = [];
        try { entries = slots.entries("sidebar.workspaces") || []; } catch (err) { entries = []; }
        for (var i = 0; i < entries.length; i++) captureStore(entries[i]);
      }

      slots.register = function (options, component) {
        var dispose = origSlotsRegister(options, component);
        if (options && options.name === "sidebar.workspaces" && options.store) bindViewStore(options.store);
        return dispose;
      };

      var unsubscribeSlots = null;
      if (origSlotsSubscribe) {
        try {
          unsubscribeSlots = origSlotsSubscribe("sidebar.workspaces", scanRegisteredStore);
        } catch (err) {
          unsubscribeSlots = null;
        }
      }
      scanRegisteredStore();

      var scanTimer = null;
      if (!viewStore) {
        var scanTries = 0;
        scanTimer = setInterval(function () {
          if (viewStore || ++scanTries > 80) {
            clearInterval(scanTimer);
            scanTimer = null;
            return;
          }
          scanRegisteredStore();
        }, 250);
      }

      var unsubscribeSessions = null;
      if (typeof sessionList.subscribe === "function") {
        unsubscribeSessions = sessionList.subscribe(function () { notifyIfOrderChanged(); });
      }
      lastNotifyKey = orderKey();

      function persistIds(ids) {
        var chain = Promise.resolve();
        for (var i = ids.length - 1; i >= 0; i--) {
          (function (id, before) {
            chain = chain.then(function () { return origInsertBefore(id, before); });
          })(ids[i], i === ids.length - 1 ? undefined : ids[i + 1]);
        }
        return chain;
      }

      if (origInsertBefore) {
        workspaces.insertBefore = function (workspaceId, beforeWorkspaceId) {
          var prelude = Promise.resolve();
          if (!freezingOrder && getOrderBy() === "updated") {
            freezingOrder = true;
            try {
              var base = origGetSnapshot();
              var current = sortWorkspaces((base && base.items) || [], sessionById());
              var ids = current.map(function (ws) { return ws.workspaceId; });
              var orders = {};
              for (var i = 0; i < current.length; i++) {
                orders[current[i].workspaceId] = recencySessionIds(current[i].sessionIds, sessionById());
              }
              prelude = (ids.length > 1 ? persistIds(ids) : Promise.resolve()).then(function () {
                var inst = viewInstance();
                if (inst && inst.actions && typeof inst.actions.setOrderBy === "function") {
                  inst.actions.setOrderBy("manual", orders);
                }
              }).catch(function (err) {
                console.warn("[dsh-workspace-recency] freeze recency order failed", err);
              });
            } catch (err) {
              console.warn("[dsh-workspace-recency] freeze recency order failed", err);
              prelude = Promise.resolve();
            } finally {
              freezingOrder = false;
            }
          }
          return prelude.then(function () { return origInsertBefore(workspaceId, beforeWorkspaceId); });
        };
      }

      function stop() {
        stopped = true;
        if (scanTimer) clearInterval(scanTimer);
        if (typeof unsubscribeSlots === "function") unsubscribeSlots();
        if (typeof unsubscribeSessions === "function") unsubscribeSessions();
        list.getSnapshot = origGetSnapshot;
        if (origSubscribe) list.subscribe = origSubscribe;
        slots.register = origSlotsRegister;
        if (origInsertBefore) workspaces.insertBefore = origInsertBefore;
      }

      if (ctx && typeof ctx.effect === "function") ctx.effect(function () { return stop; });
    };

    return module.exports;
  },
});

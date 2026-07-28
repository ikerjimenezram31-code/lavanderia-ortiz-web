"use strict";

const state = {
    user: window.LAVANDERIA_SESSION || null,
    csrf: "",
    usuarios: [],
    clientes: [],
    servicios: [],
    pedidos: [],
    pagos: [],
    entregas: [],
    promociones: [],
};

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

const loginScreen = $("#login");
const appShell = $("#app");
const loginForm = $("#loginForm");
const toast = $("#toast");
const loader = $("#loader");
let toastTimer = null;

const STATIC_DB_KEY = "lavanderia_ortiz_static_v1";
const STATIC_SESSION_KEY = "lavanderia_ortiz_static_session";
let memoryDatabase = null;
let memorySession = null;

const initialDatabase = {
    usuarios: [
        {
            id_usuario: 1,
            nombre: "Administrador",
            usuario: "admin",
            password: "1234",
            rol: "Administrador",
        },
    ],
    clientes: [
        {
            id_cliente: 1,
            nombre: "María López",
            telefono: "5512345678",
            direccion: "Cuautitlán Izcalli",
            correo: "maria@email.com",
        },
        {
            id_cliente: 2,
            nombre: "Juan Pérez",
            telefono: "5523456789",
            direccion: "Tepotzotlán",
            correo: "juan@email.com",
        },
    ],
    servicios: [
        {
            id_servicio: 1,
            nombre: "Lavado por kilogramo",
            descripcion: "Lavado profesional para prendas de uso diario.",
            precio: 25,
        },
        {
            id_servicio: 2,
            nombre: "Planchado profesional",
            descripcion: "Planchado por pieza.",
            precio: 15,
        },
        {
            id_servicio: 3,
            nombre: "Lavado en seco",
            descripcion: "Servicio para prendas delicadas.",
            precio: 80,
        },
    ],
    pedidos: [],
    detalle_pedido: [],
    pagos: [],
    entregas: [],
    promociones: [
        {
            id_promocion: 1,
            nombre: "Bienvenida",
            descuento: 10,
            fecha_inicio: "2026-07-01",
            fecha_fin: "2026-12-31",
        },
    ],
    cliente_promocion: [],
    promocion_servicio: [],
};

function clone(value) {
    return JSON.parse(JSON.stringify(value));
}

function loadDatabase() {
    try {
        const saved = localStorage.getItem(STATIC_DB_KEY);
        if (saved) return JSON.parse(saved);
    } catch {
        // Algunos navegadores limitan localStorage al abrir archivos locales.
    }
    if (!memoryDatabase) memoryDatabase = clone(initialDatabase);
    return clone(memoryDatabase);
}

function saveDatabase(database) {
    memoryDatabase = clone(database);
    try {
        localStorage.setItem(STATIC_DB_KEY, JSON.stringify(database));
    } catch {
        // La aplicación continúa funcionando durante esta pestaña.
    }
}

function readSessionId() {
    try {
        return Number(sessionStorage.getItem(STATIC_SESSION_KEY) || 0);
    } catch {
        return Number(memorySession || 0);
    }
}

function writeSessionId(id) {
    memorySession = id || null;
    try {
        if (id) sessionStorage.setItem(STATIC_SESSION_KEY, String(id));
        else sessionStorage.removeItem(STATIC_SESSION_KEY);
    } catch {
        // La sesión permanece disponible en memoria.
    }
}

function publicUser(user) {
    if (!user) return null;
    const { password, ...safeUser } = user;
    return clone(safeUser);
}

function nextId(items, key) {
    return Math.max(0, ...items.map((item) => Number(item[key]) || 0)) + 1;
}

function requestId(path) {
    const query = path.includes("?") ? path.split("?")[1] : "";
    return Number(new URLSearchParams(query).get("id") || 0);
}

function requireValue(data, keys) {
    const missing = keys.find((key) => String(data[key] ?? "").trim() === "");
    if (missing) throw new Error("Completa todos los campos obligatorios.");
}

function currentDatabaseUser(database) {
    return database.usuarios.find((item) => Number(item.id_usuario) === readSessionId()) || null;
}

function requireAdministrator(user) {
    if (user?.rol !== "Administrador") {
        throw new Error("Esta acción es exclusiva del Administrador.");
    }
}

function orderWithRelations(database, order) {
    const client = database.clientes.find((item) => Number(item.id_cliente) === Number(order.id_cliente));
    const account = database.usuarios.find((item) => Number(item.id_usuario) === Number(order.id_usuario));
    const details = database.detalle_pedido
        .filter((item) => Number(item.id_pedido) === Number(order.id_pedido))
        .map((detail) => {
            const service = database.servicios.find((item) => Number(item.id_servicio) === Number(detail.id_servicio));
            return {
                ...clone(detail),
                servicio: service?.nombre || "Servicio no disponible",
                precio: Number(service?.precio || 0),
            };
        });
    return {
        ...clone(order),
        cliente: client?.nombre || "Cliente no disponible",
        usuario_registro: account?.nombre || "Usuario no disponible",
        servicios: details.map((item) => item.servicio).join(", "),
        detalles: details,
    };
}

function paymentWithRelations(database, payment) {
    const order = database.pedidos.find((item) => Number(item.id_pedido) === Number(payment.id_pedido));
    const client = database.clientes.find((item) => Number(item.id_cliente) === Number(order?.id_cliente));
    return { ...clone(payment), cliente: client?.nombre || "Cliente no disponible" };
}

function deliveryWithRelations(database, delivery) {
    const order = database.pedidos.find((item) => Number(item.id_pedido) === Number(delivery.id_pedido));
    const client = database.clientes.find((item) => Number(item.id_cliente) === Number(order?.id_cliente));
    return { ...clone(delivery), cliente: client?.nombre || "Cliente no disponible" };
}

function escapeHTML(value) {
    return String(value ?? "")
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#039;");
}

function money(value) {
    return new Intl.NumberFormat("es-MX", {
        style: "currency",
        currency: "MXN",
    }).format(Number(value || 0));
}

function dateForInput(date = new Date()) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
}

function formatDate(value) {
    if (!value) return "—";
    return new Intl.DateTimeFormat("es-MX").format(new Date(`${value}T12:00:00`));
}

function showToast(message, type = "info") {
    clearTimeout(toastTimer);
    toast.textContent = message;
    toast.className = `toast show ${type}`;
    toastTimer = setTimeout(() => {
        toast.className = "toast";
    }, 3600);
}

function setLoading(active) {
    loader.classList.toggle("hidden", !active);
}

async function api(path, options = {}) {
    const method = String(options.method || "GET").toUpperCase();
    const data = typeof options.body === "string"
        ? JSON.parse(options.body || "{}")
        : (options.body || {});
    const endpoint = path.split("?")[0].split("/").pop();
    const database = loadDatabase();

    if (path.includes("auth/login.php")) {
        requireValue(data, ["usuario", "password"]);
        const account = database.usuarios.find((item) =>
            item.usuario.toLowerCase() === String(data.usuario).trim().toLowerCase()
            && item.password === String(data.password)
        );
        if (!account) throw new Error("Usuario o contraseña incorrectos.");
        writeSessionId(account.id_usuario);
        return {
            ok: true,
            message: "Sesión iniciada correctamente.",
            usuario: publicUser(account),
            csrf_token: "static-local",
        };
    }

    if (path.includes("auth/session.php")) {
        const account = currentDatabaseUser(database);
        return account
            ? { ok: true, authenticated: true, usuario: publicUser(account), csrf_token: "static-local" }
            : { ok: true, authenticated: false };
    }

    if (path.includes("auth/logout.php")) {
        writeSessionId(null);
        return { ok: true, message: "Sesión cerrada correctamente." };
    }

    const activeUser = currentDatabaseUser(database);
    if (!activeUser) {
        showLogin();
        throw new Error("Inicia sesión para continuar.");
    }

    if (endpoint === "dashboard.php") {
        const today = dateForInput();
        const orders = database.pedidos.map((item) => orderWithRelations(database, item));
        return {
            ok: true,
            stats: {
                pedidos_hoy: database.pedidos.filter((item) => item.fecha === today).length,
                clientes: database.clientes.length,
                servicios: database.servicios.length,
                pendientes: database.pedidos.filter((item) =>
                    ["Recibido", "Pendiente", "En proceso", "Listo"].includes(item.estado)
                ).length,
                ingresos_hoy: database.pagos
                    .filter((item) => item.fecha_pago === today)
                    .reduce((total, item) => total + Number(item.monto || 0), 0),
            },
            pedidos_recientes: orders
                .sort((a, b) => Number(b.id_pedido) - Number(a.id_pedido))
                .slice(0, 5),
        };
    }

    if (endpoint === "usuarios.php") {
        requireAdministrator(activeUser);
        const id = requestId(path);

        if (method === "GET") {
            return {
                ok: true,
                usuarios: database.usuarios
                    .map(publicUser)
                    .sort((a, b) => a.nombre.localeCompare(b.nombre, "es")),
            };
        }

        if (method === "DELETE") {
            if (id === Number(activeUser.id_usuario)) throw new Error("No puedes eliminar tu propia cuenta activa.");
            const account = database.usuarios.find((item) => Number(item.id_usuario) === id);
            if (!account) throw new Error("El usuario no existe.");
            if (database.pedidos.some((item) => Number(item.id_usuario) === id)) {
                throw new Error("No se puede eliminar porque el usuario tiene pedidos registrados.");
            }
            const adminCount = database.usuarios.filter((item) => item.rol === "Administrador").length;
            if (account.rol === "Administrador" && adminCount <= 1) {
                throw new Error("Debe permanecer al menos un Administrador.");
            }
            database.usuarios = database.usuarios.filter((item) => Number(item.id_usuario) !== id);
            saveDatabase(database);
            return { ok: true, message: "Usuario eliminado correctamente." };
        }

        requireValue(data, ["nombre", "usuario", "rol"]);
        if (!["Administrador", "Empleado"].includes(data.rol)) {
            throw new Error("El rol debe ser Administrador o Empleado.");
        }
        if (!/^[A-Za-z0-9._-]{3,50}$/.test(String(data.usuario))) {
            throw new Error("El usuario debe tener de 3 a 50 caracteres y solo usar letras, números, punto, guion o guion bajo.");
        }
        const duplicate = database.usuarios.some((item) =>
            item.usuario.toLowerCase() === String(data.usuario).toLowerCase()
            && Number(item.id_usuario) !== id
        );
        if (duplicate) throw new Error("Ese nombre de usuario ya está registrado.");

        if (method === "POST") {
            if (String(data.password || "").length < 6) {
                throw new Error("La contraseña debe tener al menos 6 caracteres.");
            }
            database.usuarios.push({
                id_usuario: nextId(database.usuarios, "id_usuario"),
                nombre: String(data.nombre).trim(),
                usuario: String(data.usuario).trim(),
                password: String(data.password),
                rol: data.rol,
            });
            saveDatabase(database);
            return { ok: true, message: "Usuario registrado correctamente." };
        }

        const account = database.usuarios.find((item) => Number(item.id_usuario) === id);
        if (!account) throw new Error("El usuario no existe.");

        if (method === "PUT") {
            if (id === Number(activeUser.id_usuario) && data.rol !== account.rol) {
                throw new Error("No puedes cambiar tu propio rol mientras la sesión está activa.");
            }
            const adminCount = database.usuarios.filter((item) => item.rol === "Administrador").length;
            if (account.rol === "Administrador" && data.rol !== "Administrador" && adminCount <= 1) {
                throw new Error("Debe permanecer al menos un Administrador.");
            }
            account.nombre = String(data.nombre).trim();
            account.usuario = String(data.usuario).trim();
            account.rol = data.rol;
            if (data.password) account.password = String(data.password);
            saveDatabase(database);
            const response = { ok: true, message: "Usuario actualizado correctamente." };
            if (id === Number(activeUser.id_usuario)) response.usuario = publicUser(account);
            return response;
        }

    }

    if (endpoint === "clientes.php") {
        const id = requestId(path);
        if (method === "GET") {
            return {
                ok: true,
                clientes: clone(database.clientes)
                    .sort((a, b) => a.nombre.localeCompare(b.nombre, "es")),
            };
        }
        if (method === "DELETE") {
            requireAdministrator(activeUser);
            if (database.pedidos.some((item) => Number(item.id_cliente) === id)) {
                throw new Error("No se puede eliminar porque el cliente tiene pedidos registrados.");
            }
            database.clientes = database.clientes.filter((item) => Number(item.id_cliente) !== id);
            saveDatabase(database);
            return { ok: true, message: "Cliente eliminado correctamente." };
        }
        requireValue(data, ["nombre", "telefono"]);
        if (method === "POST") {
            database.clientes.push({
                id_cliente: nextId(database.clientes, "id_cliente"),
                nombre: String(data.nombre).trim(),
                telefono: String(data.telefono).trim(),
                direccion: String(data.direccion || "").trim(),
                correo: String(data.correo || "").trim(),
            });
            saveDatabase(database);
            return { ok: true, message: "Cliente registrado correctamente." };
        }
        if (method === "PUT") {
            const client = database.clientes.find((item) => Number(item.id_cliente) === id);
            if (!client) throw new Error("El cliente no existe.");
            Object.assign(client, {
                nombre: String(data.nombre).trim(),
                telefono: String(data.telefono).trim(),
                direccion: String(data.direccion || "").trim(),
                correo: String(data.correo || "").trim(),
            });
            saveDatabase(database);
            return { ok: true, message: "Cliente actualizado correctamente." };
        }
    }

    if (endpoint === "servicios.php") {
        const id = requestId(path);
        if (method === "GET") {
            return {
                ok: true,
                servicios: clone(database.servicios)
                    .sort((a, b) => a.nombre.localeCompare(b.nombre, "es")),
            };
        }
        if (method === "DELETE") {
            requireAdministrator(activeUser);
            if (database.detalle_pedido.some((item) => Number(item.id_servicio) === id)) {
                throw new Error("No se puede eliminar porque el servicio aparece en pedidos.");
            }
            database.servicios = database.servicios.filter((item) => Number(item.id_servicio) !== id);
            saveDatabase(database);
            return { ok: true, message: "Servicio eliminado correctamente." };
        }
        requireValue(data, ["nombre", "precio"]);
        const price = Number(data.precio);
        if (!Number.isFinite(price) || price < 0) throw new Error("El precio es inválido.");
        if (method === "POST") {
            database.servicios.push({
                id_servicio: nextId(database.servicios, "id_servicio"),
                nombre: String(data.nombre).trim(),
                descripcion: String(data.descripcion || "").trim(),
                precio: price,
            });
            saveDatabase(database);
            return { ok: true, message: "Servicio registrado correctamente." };
        }
        if (method === "PUT") {
            const service = database.servicios.find((item) => Number(item.id_servicio) === id);
            if (!service) throw new Error("El servicio no existe.");
            Object.assign(service, {
                nombre: String(data.nombre).trim(),
                descripcion: String(data.descripcion || "").trim(),
                precio: price,
            });
            saveDatabase(database);
            return { ok: true, message: "Servicio actualizado correctamente." };
        }
    }

    if (endpoint === "pedidos.php") {
        const id = requestId(path);
        if (method === "GET" && id) {
            const order = database.pedidos.find((item) => Number(item.id_pedido) === id);
            if (!order) throw new Error("Pedido no encontrado.");
            return { ok: true, pedido: orderWithRelations(database, order) };
        }
        if (method === "GET") {
            return {
                ok: true,
                pedidos: database.pedidos
                    .map((item) => orderWithRelations(database, item))
                    .sort((a, b) => Number(b.id_pedido) - Number(a.id_pedido)),
            };
        }
        if (method === "DELETE") {
            requireAdministrator(activeUser);
            database.pagos = database.pagos.filter((item) => Number(item.id_pedido) !== id);
            database.entregas = database.entregas.filter((item) => Number(item.id_pedido) !== id);
            database.detalle_pedido = database.detalle_pedido.filter((item) => Number(item.id_pedido) !== id);
            database.pedidos = database.pedidos.filter((item) => Number(item.id_pedido) !== id);
            saveDatabase(database);
            return { ok: true, message: "Pedido eliminado correctamente." };
        }
        if (method === "PUT" && data.solo_estado) {
            const order = database.pedidos.find((item) => Number(item.id_pedido) === id);
            if (!order) throw new Error("Pedido no encontrado.");
            order.estado = String(data.estado);
            saveDatabase(database);
            return { ok: true, message: "Estado actualizado correctamente." };
        }

        requireValue(data, ["id_cliente", "fecha", "fecha_entrega", "estado", "id_servicio", "cantidad"]);
        if (String(data.fecha_entrega) < String(data.fecha)) {
            throw new Error("La fecha de entrega no puede ser anterior a la recepción.");
        }
        const service = database.servicios.find((item) => Number(item.id_servicio) === Number(data.id_servicio));
        const client = database.clientes.find((item) => Number(item.id_cliente) === Number(data.id_cliente));
        const quantity = Number(data.cantidad);
        if (!service || !client || !Number.isInteger(quantity) || quantity < 1) {
            throw new Error("Selecciona un cliente, un servicio y una cantidad válidos.");
        }
        const total = Number(service.precio) * quantity;

        if (method === "POST") {
            const idPedido = nextId(database.pedidos, "id_pedido");
            database.pedidos.push({
                id_pedido: idPedido,
                fecha: data.fecha,
                fecha_entrega: data.fecha_entrega,
                estado: data.estado,
                total,
                id_cliente: Number(data.id_cliente),
                id_usuario: Number(activeUser.id_usuario),
            });
            database.detalle_pedido.push({
                id_detalle: nextId(database.detalle_pedido, "id_detalle"),
                cantidad: quantity,
                subtotal: total,
                id_pedido: idPedido,
                id_servicio: Number(data.id_servicio),
            });
            saveDatabase(database);
            return { ok: true, message: "Pedido registrado correctamente.", id_pedido: idPedido, total };
        }

        if (method === "PUT") {
            const order = database.pedidos.find((item) => Number(item.id_pedido) === id);
            if (!order) throw new Error("Pedido no encontrado.");
            Object.assign(order, {
                fecha: data.fecha,
                fecha_entrega: data.fecha_entrega,
                estado: data.estado,
                total,
                id_cliente: Number(data.id_cliente),
            });
            database.detalle_pedido = database.detalle_pedido.filter((item) => Number(item.id_pedido) !== id);
            database.detalle_pedido.push({
                id_detalle: nextId(database.detalle_pedido, "id_detalle"),
                cantidad: quantity,
                subtotal: total,
                id_pedido: id,
                id_servicio: Number(data.id_servicio),
            });
            saveDatabase(database);
            return { ok: true, message: "Pedido actualizado correctamente.", total };
        }
    }

    if (endpoint === "pagos.php") {
        const id = requestId(path);
        if (method === "GET") {
            return {
                ok: true,
                pagos: database.pagos
                    .map((item) => paymentWithRelations(database, item))
                    .sort((a, b) => Number(b.id_pago) - Number(a.id_pago)),
            };
        }
        if (method === "DELETE") {
            requireAdministrator(activeUser);
            database.pagos = database.pagos.filter((item) => Number(item.id_pago) !== id);
            saveDatabase(database);
            return { ok: true, message: "Pago eliminado correctamente." };
        }
        requireValue(data, ["id_pedido", "fecha_pago", "monto", "metodo_pago"]);
        if (!database.pedidos.some((item) => Number(item.id_pedido) === Number(data.id_pedido))) {
            throw new Error("Selecciona un pedido válido.");
        }
        const paymentData = {
            id_pedido: Number(data.id_pedido),
            fecha_pago: data.fecha_pago,
            monto: Number(data.monto),
            metodo_pago: data.metodo_pago,
            referencia: String(data.referencia || "").trim(),
        };
        if (!Number.isFinite(paymentData.monto) || paymentData.monto <= 0) {
            throw new Error("El monto debe ser mayor que cero.");
        }
        if (method === "POST") {
            database.pagos.push({ id_pago: nextId(database.pagos, "id_pago"), ...paymentData });
            saveDatabase(database);
            return { ok: true, message: "Pago registrado correctamente." };
        }
        if (method === "PUT") {
            const payment = database.pagos.find((item) => Number(item.id_pago) === id);
            if (!payment) throw new Error("El pago no existe.");
            Object.assign(payment, paymentData);
            saveDatabase(database);
            return { ok: true, message: "Pago actualizado correctamente." };
        }
    }

    if (endpoint === "entregas.php") {
        const id = requestId(path);
        if (method === "GET") {
            return {
                ok: true,
                entregas: database.entregas
                    .map((item) => deliveryWithRelations(database, item))
                    .sort((a, b) => Number(b.id_entrega) - Number(a.id_entrega)),
            };
        }
        if (method === "DELETE") {
            requireAdministrator(activeUser);
            database.entregas = database.entregas.filter((item) => Number(item.id_entrega) !== id);
            saveDatabase(database);
            return { ok: true, message: "Entrega eliminada correctamente." };
        }
        requireValue(data, ["id_pedido", "fecha_entrega", "hora_entrega", "estado_entrega"]);
        const order = database.pedidos.find((item) => Number(item.id_pedido) === Number(data.id_pedido));
        if (!order) throw new Error("Selecciona un pedido válido.");
        const deliveryData = {
            id_pedido: Number(data.id_pedido),
            fecha_entrega: data.fecha_entrega,
            hora_entrega: data.hora_entrega,
            estado_entrega: data.estado_entrega,
            observaciones: String(data.observaciones || "").trim(),
        };
        if (method === "POST") {
            database.entregas.push({ id_entrega: nextId(database.entregas, "id_entrega"), ...deliveryData });
        } else if (method === "PUT") {
            const delivery = database.entregas.find((item) => Number(item.id_entrega) === id);
            if (!delivery) throw new Error("La entrega no existe.");
            Object.assign(delivery, deliveryData);
        }
        if (deliveryData.estado_entrega === "Entregado") order.estado = "Entregado";
        saveDatabase(database);
        return {
            ok: true,
            message: method === "POST"
                ? "Entrega registrada correctamente."
                : "Entrega actualizada correctamente.",
        };
    }

    if (endpoint === "promociones.php") {
        const id = requestId(path);
        if (method === "GET") {
            return {
                ok: true,
                promociones: database.promociones
                    .map((promotion) => ({
                        ...clone(promotion),
                        clientes_asignados: database.cliente_promocion
                            .filter((item) => Number(item.id_promocion) === Number(promotion.id_promocion)).length,
                        servicios_asignados: database.promocion_servicio
                            .filter((item) => Number(item.id_promocion) === Number(promotion.id_promocion)).length,
                    }))
                    .sort((a, b) => b.fecha_inicio.localeCompare(a.fecha_inicio)),
            };
        }
        if (method === "DELETE") {
            requireAdministrator(activeUser);
            database.cliente_promocion = database.cliente_promocion
                .filter((item) => Number(item.id_promocion) !== id);
            database.promocion_servicio = database.promocion_servicio
                .filter((item) => Number(item.id_promocion) !== id);
            database.promociones = database.promociones.filter((item) => Number(item.id_promocion) !== id);
            saveDatabase(database);
            return { ok: true, message: "Promoción eliminada correctamente." };
        }
        requireValue(data, ["nombre", "descuento", "fecha_inicio", "fecha_fin"]);
        const discount = Number(data.descuento);
        if (!Number.isFinite(discount) || discount < 0 || discount > 100) {
            throw new Error("El descuento debe estar entre 0 y 100.");
        }
        if (String(data.fecha_fin) < String(data.fecha_inicio)) {
            throw new Error("La fecha final no puede ser anterior a la inicial.");
        }
        const promotionData = {
            nombre: String(data.nombre).trim(),
            descuento: discount,
            fecha_inicio: data.fecha_inicio,
            fecha_fin: data.fecha_fin,
        };
        if (method === "POST") {
            database.promociones.push({
                id_promocion: nextId(database.promociones, "id_promocion"),
                ...promotionData,
            });
            saveDatabase(database);
            return { ok: true, message: "Promoción registrada correctamente." };
        }
        if (method === "PUT") {
            const promotion = database.promociones.find((item) => Number(item.id_promocion) === id);
            if (!promotion) throw new Error("La promoción no existe.");
            Object.assign(promotion, promotionData);
            saveDatabase(database);
            return { ok: true, message: "Promoción actualizada correctamente." };
        }
    }

    throw new Error("Operación no disponible en esta versión estática.");
}

function showLogin() {
    state.user = null;
    state.csrf = "";
    applyPermissions();
    appShell.classList.add("hidden");
    loginScreen.classList.remove("hidden");
    loginForm.reset();
}

function showApp(user) {
    state.user = user;
    loginScreen.classList.add("hidden");
    appShell.classList.remove("hidden");
    $("#sessionName").textContent = user?.nombre || "Usuario";
    $("#sessionRole").textContent = user?.rol || "";
    applyPermissions();
    showView("inicio");
}

function isAdmin() {
    return String(state.user?.rol || "").toLowerCase() === "administrador";
}

function applyPermissions() {
    $$("[data-admin-only]").forEach((element) => {
        element.hidden = !isAdmin();
    });
}

function showView(id) {
    if (id === "usuarios" && !isAdmin()) {
        id = "inicio";
    }
    $$(".view").forEach((view) => view.classList.toggle("hidden", view.id !== id));
    $$(".nav-link").forEach((link) => {
        link.classList.toggle("active", link.dataset.view === id);
    });
    $("#sidebar").classList.remove("open");
}

async function initSession() {
    try {
        const data = await api("api/auth/session.php");
        if (!data.authenticated) {
            showLogin();
            return;
        }
        state.csrf = data.csrf_token;
        showApp(data.usuario);
        await loadAll();
    } catch (error) {
        showLogin();
        showToast(error.message, "error");
    }
}

async function loadAll() {
    setLoading(true);
    try {
        const requests = [
            loadDashboard(),
            loadClientes(),
            loadServicios(),
            loadPedidos(),
            loadPagos(),
            loadEntregas(),
            loadPromociones(),
        ];
        if (isAdmin()) {
            requests.push(loadUsuarios());
        } else {
            state.usuarios = [];
            renderUsuarios();
        }
        await Promise.all(requests);
        populateSelects();
    } catch (error) {
        showToast(error.message, "error");
    } finally {
        setLoading(false);
    }
}

async function loadDashboard() {
    const data = await api("api/dashboard.php");
    $("#statPedidosHoy").textContent = data.stats.pedidos_hoy;
    $("#statClientes").textContent = data.stats.clientes;
    $("#statServicios").textContent = data.stats.servicios;
    $("#statPendientes").textContent = data.stats.pendientes;
    $("#statIngresos").textContent = money(data.stats.ingresos_hoy);

    $("#recentOrdersBody").innerHTML = data.pedidos_recientes.length
        ? data.pedidos_recientes.map((order) => `
            <tr>
                <td>#${order.id_pedido}</td>
                <td>${escapeHTML(order.cliente)}</td>
                <td>${formatDate(order.fecha_entrega)}</td>
                <td>${statusBadge(order.estado)}</td>
                <td>${money(order.total)}</td>
            </tr>
        `).join("")
        : emptyRow(5, "Aún no hay pedidos registrados.");
}

async function loadClientes() {
    const data = await api("api/clientes.php");
    state.clientes = data.clientes;
    renderClientes();
    populateSelects();
}

async function loadUsuarios() {
    const data = await api("api/usuarios.php");
    state.usuarios = data.usuarios;
    renderUsuarios();
}

function renderUsuarios() {
    $("#usuariosBody").innerHTML = state.usuarios.length
        ? state.usuarios.map((account) => {
            const ownAccount = Number(account.id_usuario) === Number(state.user?.id_usuario);
            const roleType = account.rol === "Administrador" ? "success" : "info";
            return `
                <tr>
                    <td>${account.id_usuario}</td>
                    <td>${escapeHTML(account.nombre)}</td>
                    <td>${escapeHTML(account.usuario)}</td>
                    <td><span class="badge ${roleType}">${escapeHTML(account.rol)}</span></td>
                    <td>
                        <div class="actions">
                            <button class="action-button edit" data-action="editar-usuario" data-id="${account.id_usuario}" title="Editar">✎</button>
                            <button class="action-button delete" data-action="eliminar-usuario" data-id="${account.id_usuario}"
                                    title="${ownAccount ? "No puedes eliminar tu cuenta activa" : "Eliminar"}"
                                    ${ownAccount ? "disabled" : ""}>🗑</button>
                        </div>
                    </td>
                </tr>
            `;
        }).join("")
        : emptyRow(5, "No hay usuarios registrados.");
}

function renderClientes(list = state.clientes) {
    $("#clientesBody").innerHTML = list.length
        ? list.map((client) => `
            <tr>
                <td>${client.id_cliente}</td>
                <td>${escapeHTML(client.nombre)}</td>
                <td>${escapeHTML(client.telefono)}</td>
                <td>${escapeHTML(client.correo || "—")}</td>
                <td>${escapeHTML(client.direccion || "—")}</td>
                <td>
                    <div class="actions">
                        <button class="action-button edit" data-action="editar-cliente" data-id="${client.id_cliente}" title="Editar">✎</button>
                        <button class="action-button delete" data-action="eliminar-cliente" data-id="${client.id_cliente}" title="Eliminar">🗑</button>
                    </div>
                </td>
            </tr>
        `).join("")
        : emptyRow(6, "No se encontraron clientes.");
}

async function loadServicios() {
    const data = await api("api/servicios.php");
    state.servicios = data.servicios;
    renderServicios();
    populateSelects();
}

function renderServicios() {
    $("#servicesGrid").innerHTML = state.servicios.length
        ? state.servicios.map((service) => `
            <article class="service-card">
                <span class="service-card-icon">🧺</span>
                <h2>${escapeHTML(service.nombre)}</h2>
                <p>${escapeHTML(service.descripcion || "Servicio de Lavandería Ortiz.")}</p>
                <strong class="service-price">${money(service.precio)}</strong>
                <div class="service-actions">
                    <button class="button primary" data-action="solicitar-servicio" data-id="${service.id_servicio}">Solicitar</button>
                    <button class="action-button edit" data-action="editar-servicio" data-id="${service.id_servicio}" title="Editar">✎</button>
                    <button class="action-button delete" data-action="eliminar-servicio" data-id="${service.id_servicio}" title="Eliminar">🗑</button>
                </div>
            </article>
        `).join("")
        : '<article class="panel empty-row">No hay servicios registrados.</article>';
}

async function loadPedidos() {
    const data = await api("api/pedidos.php");
    state.pedidos = data.pedidos;
    renderPedidos();
    populateSelects();
}

function renderPedidos(list = state.pedidos) {
    $("#pedidosBody").innerHTML = list.length
        ? list.map((order) => `
            <tr>
                <td>#${order.id_pedido}</td>
                <td>${escapeHTML(order.cliente)}</td>
                <td>${escapeHTML(order.servicios || "Sin detalle")}</td>
                <td>${formatDate(order.fecha)}</td>
                <td>${formatDate(order.fecha_entrega)}</td>
                <td>${money(order.total)}</td>
                <td>${statusBadge(order.estado)}</td>
                <td>
                    <div class="actions">
                        <button class="action-button" data-action="ver-pedido" data-id="${order.id_pedido}" title="Ver">Ver</button>
                        <button class="action-button edit" data-action="editar-pedido" data-id="${order.id_pedido}" title="Editar">✎</button>
                        <button class="action-button advance" data-action="avanzar-pedido" data-id="${order.id_pedido}" title="Avanzar estado">→</button>
                        <button class="action-button delete" data-action="eliminar-pedido" data-id="${order.id_pedido}" title="Eliminar">🗑</button>
                    </div>
                </td>
            </tr>
        `).join("")
        : emptyRow(8, "No se encontraron pedidos.");
}

async function loadPagos() {
    const data = await api("api/pagos.php");
    state.pagos = data.pagos;
    $("#pagosBody").innerHTML = state.pagos.length
        ? state.pagos.map((payment) => `
            <tr>
                <td>${payment.id_pago}</td>
                <td>#${payment.id_pedido}</td>
                <td>${escapeHTML(payment.cliente)}</td>
                <td>${formatDate(payment.fecha_pago)}</td>
                <td>${money(payment.monto)}</td>
                <td>${escapeHTML(payment.metodo_pago)}</td>
                <td>${escapeHTML(payment.referencia || "—")}</td>
                <td>
                    <div class="actions">
                        <button class="action-button edit" data-action="editar-pago" data-id="${payment.id_pago}">✎</button>
                        <button class="action-button delete" data-action="eliminar-pago" data-id="${payment.id_pago}">🗑</button>
                    </div>
                </td>
            </tr>
        `).join("")
        : emptyRow(8, "Aún no hay pagos registrados.");
}

async function loadEntregas() {
    const data = await api("api/entregas.php");
    state.entregas = data.entregas;
    $("#entregasBody").innerHTML = state.entregas.length
        ? state.entregas.map((delivery) => `
            <tr>
                <td>${delivery.id_entrega}</td>
                <td>#${delivery.id_pedido}</td>
                <td>${escapeHTML(delivery.cliente)}</td>
                <td>${formatDate(delivery.fecha_entrega)}</td>
                <td>${escapeHTML(String(delivery.hora_entrega).slice(0, 5))}</td>
                <td>${statusBadge(delivery.estado_entrega)}</td>
                <td>${escapeHTML(delivery.observaciones || "—")}</td>
                <td>
                    <div class="actions">
                        <button class="action-button edit" data-action="editar-entrega" data-id="${delivery.id_entrega}">✎</button>
                        <button class="action-button delete" data-action="eliminar-entrega" data-id="${delivery.id_entrega}">🗑</button>
                    </div>
                </td>
            </tr>
        `).join("")
        : emptyRow(8, "Aún no hay entregas registradas.");
}

async function loadPromociones() {
    const data = await api("api/promociones.php");
    state.promociones = data.promociones;
    $("#promocionesBody").innerHTML = state.promociones.length
        ? state.promociones.map((promotion) => `
            <tr>
                <td>${promotion.id_promocion}</td>
                <td>${escapeHTML(promotion.nombre)}</td>
                <td>${Number(promotion.descuento).toFixed(2)}%</td>
                <td>${formatDate(promotion.fecha_inicio)}</td>
                <td>${formatDate(promotion.fecha_fin)}</td>
                <td>${promotion.clientes_asignados}</td>
                <td>${promotion.servicios_asignados}</td>
                <td>
                    <div class="actions">
                        <button class="action-button edit" data-action="editar-promocion" data-id="${promotion.id_promocion}">✎</button>
                        <button class="action-button delete" data-action="eliminar-promocion" data-id="${promotion.id_promocion}">🗑</button>
                    </div>
                </td>
            </tr>
        `).join("")
        : emptyRow(8, "No hay promociones registradas.");
}

function emptyRow(columns, message) {
    return `<tr><td class="empty-row" colspan="${columns}">${escapeHTML(message)}</td></tr>`;
}

function statusBadge(status) {
    const value = String(status || "Sin estado");
    const normalized = value.toLowerCase();
    let type = "info";
    if (["entregado", "completado", "activo"].includes(normalized)) type = "success";
    if (["pendiente", "en proceso", "programada", "recibido"].includes(normalized)) type = "warning";
    if (["cancelado", "inactivo"].includes(normalized)) type = "danger";
    return `<span class="badge ${type}">${escapeHTML(value)}</span>`;
}

function populateSelects() {
    const clientOptions = state.clientes.map((client) =>
        `<option value="${client.id_cliente}">${escapeHTML(client.nombre)} / ${client.id_cliente}</option>`
    ).join("");
    const serviceOptions = state.servicios.map((service) =>
        `<option value="${service.id_servicio}">${escapeHTML(service.nombre)} — ${money(service.precio)}</option>`
    ).join("");
    const orderOptions = state.pedidos.map((order) =>
        `<option value="${order.id_pedido}">#${order.id_pedido} — ${escapeHTML(order.cliente)} — ${money(order.total)}</option>`
    ).join("");

    if ($("#pedidoCliente")) $("#pedidoCliente").innerHTML = `<option value="">Selecciona un cliente</option>${clientOptions}`;
    if ($("#pedidoServicio")) $("#pedidoServicio").innerHTML = `<option value="">Selecciona un servicio</option>${serviceOptions}`;
    if ($("#pagoPedido")) $("#pagoPedido").innerHTML = `<option value="">Selecciona un pedido</option>${orderOptions}`;
    if ($("#entregaPedido")) $("#entregaPedido").innerHTML = `<option value="">Selecciona un pedido</option>${orderOptions}`;
}

function openDialog(id) {
    const dialog = $(`#${id}`);
    if (dialog && !dialog.open) dialog.showModal();
}

function closeDialog(button) {
    const dialog = button.closest("dialog");
    if (dialog) dialog.close();
}

function resetUsuario(account = null) {
    $("#usuarioForm").reset();
    const ownAccount = Number(account?.id_usuario) === Number(state.user?.id_usuario);
    $("#usuarioId").value = account?.id_usuario || "";
    $("#usuarioNombre").value = account?.nombre || "";
    $("#usuarioCuenta").value = account?.usuario || "";
    $("#usuarioRol").value = account?.rol || "Empleado";
    $("#usuarioRol").disabled = ownAccount;
    $("#usuarioPassword").required = !account;
    $("#usuarioPasswordConfirm").required = !account;
    $("#usuarioDialogTitle").textContent = account ? "Editar usuario" : "Nuevo usuario";
    $("#usuarioPasswordHelp").textContent = account
        ? "Deja la contraseña vacía para conservar la actual."
        : "La contraseña debe tener al menos 6 caracteres.";
    $("#usuarioRoleHelp").textContent = ownAccount
        ? "Tu propio rol no puede cambiarse mientras esta sesión está activa."
        : "El Administrador gestiona cuentas; el Empleado registra y actualiza la operación diaria.";
}

function resetCliente(client = null) {
    $("#clienteForm").reset();
    $("#clienteId").value = client?.id_cliente || "";
    $("#clienteNombre").value = client?.nombre || "";
    $("#clienteTelefono").value = client?.telefono || "";
    $("#clienteCorreo").value = client?.correo || "";
    $("#clienteDireccion").value = client?.direccion || "";
    $("#clienteDialogTitle").textContent = client ? "Editar cliente" : "Nuevo cliente";
}

function resetServicio(service = null) {
    $("#servicioForm").reset();
    $("#servicioId").value = service?.id_servicio || "";
    $("#servicioNombre").value = service?.nombre || "";
    $("#servicioDescripcion").value = service?.descripcion || "";
    $("#servicioPrecio").value = service?.precio || "";
    $("#servicioDialogTitle").textContent = service ? "Editar servicio" : "Nuevo servicio";
}

function resetPedido(order = null) {
    $("#pedidoForm").reset();
    $("#pedidoId").value = order?.id_pedido || "";
    $("#pedidoCliente").value = order?.id_cliente || "";
    $("#pedidoFecha").value = order?.fecha || dateForInput();
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 2);
    $("#pedidoFechaEntrega").value = order?.fecha_entrega || dateForInput(tomorrow);
    $("#pedidoEstado").value = order?.estado || "Recibido";
    const detail = order?.detalles?.[0];
    $("#pedidoServicio").value = detail?.id_servicio || "";
    $("#pedidoCantidad").value = detail?.cantidad || 1;
    $("#pedidoDialogTitle").textContent = order ? `Editar pedido #${order.id_pedido}` : "Nuevo pedido";
    calculateOrderTotal();
}

function resetPago(payment = null) {
    $("#pagoForm").reset();
    $("#pagoId").value = payment?.id_pago || "";
    $("#pagoPedido").value = payment?.id_pedido || "";
    $("#pagoFecha").value = payment?.fecha_pago || dateForInput();
    $("#pagoMonto").value = payment?.monto || "";
    $("#pagoMetodo").value = payment?.metodo_pago || "Efectivo";
    $("#pagoReferencia").value = payment?.referencia || "";
    $("#pagoDialogTitle").textContent = payment ? "Editar pago" : "Registrar pago";
}

function resetEntrega(delivery = null) {
    $("#entregaForm").reset();
    $("#entregaId").value = delivery?.id_entrega || "";
    $("#entregaPedido").value = delivery?.id_pedido || "";
    $("#entregaFecha").value = delivery?.fecha_entrega || dateForInput();
    $("#entregaHora").value = delivery?.hora_entrega?.slice(0, 5) || new Date().toTimeString().slice(0, 5);
    $("#entregaEstado").value = delivery?.estado_entrega || "Pendiente";
    $("#entregaObservaciones").value = delivery?.observaciones || "";
    $("#entregaDialogTitle").textContent = delivery ? "Editar entrega" : "Registrar entrega";
}

function resetPromocion(promotion = null) {
    $("#promocionForm").reset();
    $("#promocionId").value = promotion?.id_promocion || "";
    $("#promocionNombre").value = promotion?.nombre || "";
    $("#promocionDescuento").value = promotion?.descuento || "";
    $("#promocionInicio").value = promotion?.fecha_inicio || dateForInput();
    $("#promocionFin").value = promotion?.fecha_fin || dateForInput();
    $("#promocionDialogTitle").textContent = promotion ? "Editar promoción" : "Nueva promoción";
}

function calculateOrderTotal() {
    const service = state.servicios.find((item) => Number(item.id_servicio) === Number($("#pedidoServicio").value));
    const quantity = Math.max(1, Number($("#pedidoCantidad").value || 1));
    $("#pedidoTotal").value = money((Number(service?.precio) || 0) * quantity);
}

async function saveUsuario(event) {
    event.preventDefault();
    const id = $("#usuarioId").value;
    const password = $("#usuarioPassword").value;
    const confirmation = $("#usuarioPasswordConfirm").value;

    if (password && password.length < 6) {
        throw new Error("La contraseña debe tener al menos 6 caracteres.");
    }
    if (password !== confirmation) {
        throw new Error("Las contraseñas no coinciden.");
    }

    const data = await api(`api/usuarios.php${id ? `?id=${id}` : ""}`, {
        method: id ? "PUT" : "POST",
        body: {
            nombre: $("#usuarioNombre").value.trim(),
            usuario: $("#usuarioCuenta").value.trim(),
            password,
            rol: $("#usuarioRol").value,
        },
    });
    $("#usuarioDialog").close();
    if (data.usuario) {
        state.user = data.usuario;
        $("#sessionName").textContent = data.usuario.nombre;
        $("#sessionRole").textContent = data.usuario.rol;
        applyPermissions();
    }
    showToast(data.message, "success");
    await loadUsuarios();
}

async function saveCliente(event) {
    event.preventDefault();
    const id = $("#clienteId").value;
    const payload = {
        nombre: $("#clienteNombre").value.trim(),
        telefono: $("#clienteTelefono").value.trim(),
        correo: $("#clienteCorreo").value.trim(),
        direccion: $("#clienteDireccion").value.trim(),
    };
    const data = await api(`api/clientes.php${id ? `?id=${id}` : ""}`, {
        method: id ? "PUT" : "POST",
        body: payload,
    });
    $("#clienteDialog").close();
    showToast(data.message, "success");
    await Promise.all([loadClientes(), loadDashboard()]);
}

async function saveServicio(event) {
    event.preventDefault();
    const id = $("#servicioId").value;
    const data = await api(`api/servicios.php${id ? `?id=${id}` : ""}`, {
        method: id ? "PUT" : "POST",
        body: {
            nombre: $("#servicioNombre").value.trim(),
            descripcion: $("#servicioDescripcion").value.trim(),
            precio: $("#servicioPrecio").value,
        },
    });
    $("#servicioDialog").close();
    showToast(data.message, "success");
    await Promise.all([loadServicios(), loadDashboard()]);
}

async function savePedido(event) {
    event.preventDefault();
    const id = $("#pedidoId").value;
    const data = await api(`api/pedidos.php${id ? `?id=${id}` : ""}`, {
        method: id ? "PUT" : "POST",
        body: {
            id_cliente: $("#pedidoCliente").value,
            fecha: $("#pedidoFecha").value,
            fecha_entrega: $("#pedidoFechaEntrega").value,
            estado: $("#pedidoEstado").value,
            id_servicio: $("#pedidoServicio").value,
            cantidad: $("#pedidoCantidad").value,
        },
    });
    $("#pedidoDialog").close();
    showToast(data.message, "success");
    await Promise.all([loadPedidos(), loadDashboard()]);
}

async function savePago(event) {
    event.preventDefault();
    const id = $("#pagoId").value;
    const data = await api(`api/pagos.php${id ? `?id=${id}` : ""}`, {
        method: id ? "PUT" : "POST",
        body: {
            id_pedido: $("#pagoPedido").value,
            fecha_pago: $("#pagoFecha").value,
            monto: $("#pagoMonto").value,
            metodo_pago: $("#pagoMetodo").value,
            referencia: $("#pagoReferencia").value.trim(),
        },
    });
    $("#pagoDialog").close();
    showToast(data.message, "success");
    await Promise.all([loadPagos(), loadDashboard()]);
}

async function saveEntrega(event) {
    event.preventDefault();
    const id = $("#entregaId").value;
    const data = await api(`api/entregas.php${id ? `?id=${id}` : ""}`, {
        method: id ? "PUT" : "POST",
        body: {
            id_pedido: $("#entregaPedido").value,
            fecha_entrega: $("#entregaFecha").value,
            hora_entrega: $("#entregaHora").value,
            estado_entrega: $("#entregaEstado").value,
            observaciones: $("#entregaObservaciones").value.trim(),
        },
    });
    $("#entregaDialog").close();
    showToast(data.message, "success");
    await Promise.all([loadEntregas(), loadPedidos(), loadDashboard()]);
}

async function savePromocion(event) {
    event.preventDefault();
    const id = $("#promocionId").value;
    const data = await api(`api/promociones.php${id ? `?id=${id}` : ""}`, {
        method: id ? "PUT" : "POST",
        body: {
            nombre: $("#promocionNombre").value.trim(),
            descuento: $("#promocionDescuento").value,
            fecha_inicio: $("#promocionInicio").value,
            fecha_fin: $("#promocionFin").value,
        },
    });
    $("#promocionDialog").close();
    showToast(data.message, "success");
    await loadPromociones();
}

async function removeResource(resource, id, label, reload) {
    if (!confirm(`¿Deseas eliminar ${label}? Se actualizarán los datos guardados en este navegador.`)) return;
    const data = await api(`api/${resource}.php?id=${id}`, { method: "DELETE" });
    showToast(data.message, "success");
    await reload();
}

async function handleAction(action, id) {
    if (action === "nuevo-usuario") {
        resetUsuario();
        openDialog("usuarioDialog");
    }
    if (action === "editar-usuario") {
        resetUsuario(state.usuarios.find((item) => Number(item.id_usuario) === Number(id)));
        openDialog("usuarioDialog");
    }
    if (action === "eliminar-usuario") {
        await removeResource("usuarios", id, "este usuario", loadUsuarios);
    }

    if (action === "nuevo-cliente") {
        resetCliente();
        openDialog("clienteDialog");
    }
    if (action === "editar-cliente") {
        resetCliente(state.clientes.find((item) => Number(item.id_cliente) === Number(id)));
        openDialog("clienteDialog");
    }
    if (action === "eliminar-cliente") {
        await removeResource("clientes", id, "este cliente", async () => {
            await Promise.all([loadClientes(), loadDashboard()]);
        });
    }

    if (action === "nuevo-servicio") {
        resetServicio();
        openDialog("servicioDialog");
    }
    if (action === "editar-servicio") {
        resetServicio(state.servicios.find((item) => Number(item.id_servicio) === Number(id)));
        openDialog("servicioDialog");
    }
    if (action === "eliminar-servicio") {
        await removeResource("servicios", id, "este servicio", async () => {
            await Promise.all([loadServicios(), loadDashboard()]);
        });
    }
    if (action === "solicitar-servicio") {
        resetPedido();
        $("#pedidoServicio").value = id;
        calculateOrderTotal();
        openDialog("pedidoDialog");
    }

    if (action === "nuevo-pedido") {
        resetPedido();
        openDialog("pedidoDialog");
    }
    if (action === "ver-pedido") {
        await showOrderDetail(id);
    }
    if (action === "editar-pedido") {
        const data = await api(`api/pedidos.php?id=${id}`);
        resetPedido(data.pedido);
        openDialog("pedidoDialog");
    }
    if (action === "avanzar-pedido") {
        const order = state.pedidos.find((item) => Number(item.id_pedido) === Number(id));
        const states = ["Recibido", "Pendiente", "En proceso", "Listo", "Entregado"];
        const current = states.indexOf(order?.estado);
        const next = states[Math.min(current + 1, states.length - 1)] || "En proceso";
        const data = await api(`api/pedidos.php?id=${id}`, {
            method: "PUT",
            body: { solo_estado: true, estado: next },
        });
        showToast(data.message, "success");
        await Promise.all([loadPedidos(), loadDashboard()]);
    }
    if (action === "eliminar-pedido") {
        await removeResource("pedidos", id, "este pedido y sus registros dependientes", async () => {
            await Promise.all([loadPedidos(), loadPagos(), loadEntregas(), loadDashboard()]);
        });
    }

    if (action === "nuevo-pago") {
        resetPago();
        openDialog("pagoDialog");
    }
    if (action === "editar-pago") {
        resetPago(state.pagos.find((item) => Number(item.id_pago) === Number(id)));
        openDialog("pagoDialog");
    }
    if (action === "eliminar-pago") {
        await removeResource("pagos", id, "este pago", async () => {
            await Promise.all([loadPagos(), loadDashboard()]);
        });
    }

    if (action === "nueva-entrega") {
        resetEntrega();
        openDialog("entregaDialog");
    }
    if (action === "editar-entrega") {
        resetEntrega(state.entregas.find((item) => Number(item.id_entrega) === Number(id)));
        openDialog("entregaDialog");
    }
    if (action === "eliminar-entrega") {
        await removeResource("entregas", id, "esta entrega", loadEntregas);
    }

    if (action === "nueva-promocion") {
        resetPromocion();
        openDialog("promocionDialog");
    }
    if (action === "editar-promocion") {
        resetPromocion(state.promociones.find((item) => Number(item.id_promocion) === Number(id)));
        openDialog("promocionDialog");
    }
    if (action === "eliminar-promocion") {
        await removeResource("promociones", id, "esta promoción y sus asignaciones", loadPromociones);
    }
}

async function showOrderDetail(id) {
    const data = await api(`api/pedidos.php?id=${id}`);
    const order = data.pedido;
    $("#detalleTitle").textContent = `Pedido #${order.id_pedido}`;
    $("#detalleContent").innerHTML = `
        <div class="detail-grid">
            <div class="detail-item"><small>Cliente</small><strong>${escapeHTML(order.cliente)}</strong></div>
            <div class="detail-item"><small>Registró</small><strong>${escapeHTML(order.usuario_registro)}</strong></div>
            <div class="detail-item"><small>Recepción</small><strong>${formatDate(order.fecha)}</strong></div>
            <div class="detail-item"><small>Entrega</small><strong>${formatDate(order.fecha_entrega)}</strong></div>
            <div class="detail-item"><small>Estado</small><strong>${escapeHTML(order.estado)}</strong></div>
            <div class="detail-item"><small>Total</small><strong>${money(order.total)}</strong></div>
        </div>
        <div class="table-wrap" style="margin-top:16px">
            <table>
                <thead><tr><th>Servicio</th><th>Cantidad</th><th>Precio</th><th>Subtotal</th></tr></thead>
                <tbody>
                    ${order.detalles.map((detail) => `
                        <tr>
                            <td>${escapeHTML(detail.servicio)}</td>
                            <td>${detail.cantidad}</td>
                            <td>${money(detail.precio)}</td>
                            <td>${money(detail.subtotal)}</td>
                        </tr>
                    `).join("")}
                </tbody>
            </table>
        </div>
    `;
    openDialog("detalleDialog");
}

function exportClientes() {
    const rows = [
        ["id_cliente", "nombre", "telefono", "direccion", "correo"],
        ...state.clientes.map((client) => [
            client.id_cliente,
            client.nombre,
            client.telefono,
            client.direccion || "",
            client.correo || "",
        ]),
    ];
    const csv = rows.map((row) =>
        row.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(",")
    ).join("\r\n");
    const blob = new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = "clientes_lavanderia_ortiz.csv";
    link.click();
    URL.revokeObjectURL(link.href);
}

loginForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const submit = $("button[type='submit']", loginForm);
    submit.disabled = true;
    try {
        const data = await api("api/auth/login.php", {
            method: "POST",
            body: {
                usuario: $("#usuario").value.trim(),
                password: $("#password").value,
            },
        });
        state.csrf = data.csrf_token;
        showApp(data.usuario);
        showToast(`Bienvenido, ${data.usuario.nombre}.`, "success");
        await loadAll();
    } catch (error) {
        showToast(error.message, "error");
    } finally {
        submit.disabled = false;
    }
});

$("#verPassword").addEventListener("click", () => {
    const field = $("#password");
    field.type = field.type === "password" ? "text" : "password";
    $("#verPassword").textContent = field.type === "password" ? "👁" : "🙈";
});

$("#cerrarSesion").addEventListener("click", async () => {
    if (!confirm("¿Deseas cerrar la sesión?")) return;
    try {
        await api("api/auth/logout.php", { method: "POST", body: {} });
        showLogin();
        showToast("Sesión cerrada.", "success");
    } catch (error) {
        showToast(error.message, "error");
    }
});

document.addEventListener("click", async (event) => {
    const viewTarget = event.target.closest("[data-view]");
    if (viewTarget) showView(viewTarget.dataset.view);

    const actionTarget = event.target.closest("[data-action]");
    if (actionTarget) {
        try {
            actionTarget.disabled = true;
            await handleAction(actionTarget.dataset.action, actionTarget.dataset.id);
        } catch (error) {
            showToast(error.message, "error");
        } finally {
            actionTarget.disabled = false;
        }
    }

    const closeTarget = event.target.closest(".close-modal");
    if (closeTarget) closeDialog(closeTarget);
});

$("#menuToggle").addEventListener("click", () => $("#sidebar").classList.toggle("open"));

$("#usuarioForm").addEventListener("submit", (event) => saveUsuario(event).catch((error) => showToast(error.message, "error")));
$("#clienteForm").addEventListener("submit", (event) => saveCliente(event).catch((error) => showToast(error.message, "error")));
$("#servicioForm").addEventListener("submit", (event) => saveServicio(event).catch((error) => showToast(error.message, "error")));
$("#pedidoForm").addEventListener("submit", (event) => savePedido(event).catch((error) => showToast(error.message, "error")));
$("#pagoForm").addEventListener("submit", (event) => savePago(event).catch((error) => showToast(error.message, "error")));
$("#entregaForm").addEventListener("submit", (event) => saveEntrega(event).catch((error) => showToast(error.message, "error")));
$("#promocionForm").addEventListener("submit", (event) => savePromocion(event).catch((error) => showToast(error.message, "error")));

$("#pedidoServicio").addEventListener("change", calculateOrderTotal);
$("#pedidoCantidad").addEventListener("input", calculateOrderTotal);

$("#buscarCliente").addEventListener("input", (event) => {
    const query = event.target.value.trim().toLowerCase();
    const filtered = state.clientes.filter((client) => [
        client.nombre,
        client.telefono,
        client.correo,
        client.direccion,
    ].some((value) => String(value || "").toLowerCase().includes(query)));
    renderClientes(filtered);
});

function applyOrderFilters() {
    const query = $("#buscarPedido").value.trim().toLowerCase();
    const status = $("#filtroEstado").value;
    const filtered = state.pedidos.filter((order) => {
        const matchesQuery = !query
            || String(order.id_pedido).includes(query)
            || String(order.cliente || "").toLowerCase().includes(query);
        const matchesStatus = !status || order.estado === status;
        return matchesQuery && matchesStatus;
    });
    renderPedidos(filtered);
}
$("#buscarPedido").addEventListener("input", applyOrderFilters);
$("#filtroEstado").addEventListener("change", applyOrderFilters);

$("#exportarClientes").addEventListener("click", exportClientes);
$("#imprimirPedidos").addEventListener("click", () => window.print());

$("#formContacto").addEventListener("submit", (event) => {
    event.preventDefault();
    event.currentTarget.reset();
    showToast("Mensaje preparado correctamente. Este formulario es informativo.", "success");
});

function updateClock() {
    const now = new Date();
    $("#fechaActual").textContent = new Intl.DateTimeFormat("es-MX", {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric",
    }).format(now);
    $("#horaActual").textContent = new Intl.DateTimeFormat("es-MX", {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
    }).format(now);
}

updateClock();
setInterval(updateClock, 1000);
initSession();

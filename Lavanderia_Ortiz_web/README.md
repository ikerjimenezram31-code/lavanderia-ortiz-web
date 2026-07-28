# Lavandería Ortiz — versión web estática

Esta copia conserva el diseño, los módulos y los roles del proyecto dinámico,
pero funciona sin XAMPP, PHP ni MySQL.

## Cómo abrirla

1. Descomprime el archivo ZIP.
2. Abre `index.html` con Chrome, Edge o Firefox.
3. Inicia sesión con:

   - Usuario: `admin`
   - Contraseña: `1234`

No necesitas instalar ni iniciar XAMPP.

## Funcionamiento

- Los datos se guardan en `localStorage`, es decir, únicamente en el navegador
  y equipo donde se utiliza la página.
- La sesión se conserva en la pestaña mediante `sessionStorage`.
- El rol **Administrador** puede gestionar cuentas, elegir los roles
  `Administrador` o `Empleado` y eliminar registros.
- El rol **Empleado** puede registrar y actualizar la operación diaria, pero no
  administra usuarios ni elimina información.
- Para probar el rol Empleado, inicia como Administrador, abre **Usuarios** y
  registra una cuenta nueva.

## Estructura lógica conservada

La información local mantiene los mismos nombres y relaciones de las diez
tablas definidas para el proyecto:

1. `usuarios`
2. `clientes`
3. `servicios`
4. `pedidos`
5. `detalle_pedido`
6. `pagos`
7. `entregas`
8. `promociones`
9. `cliente_promocion`
10. `promocion_servicio`

La versión estática no modifica la base de datos entregada porque no se conecta
a ella. Solo simula su estructura en el navegador para que los formularios,
listas, búsquedas, roles y operaciones funcionen durante la demostración.

## Restablecer los datos iniciales

Si deseas borrar los cambios de prueba, abre las herramientas del navegador,
entra en **Application/Aplicación → Local Storage** y elimina la clave
`lavanderia_ortiz_static_v1`. Al recargar la página volverán los datos iniciales.

## Importante

El control de acceso de una página completamente estática es demostrativo. Para
uso real con varias personas, datos compartidos y contraseñas protegidas debe
utilizarse la versión PHP + MySQL.

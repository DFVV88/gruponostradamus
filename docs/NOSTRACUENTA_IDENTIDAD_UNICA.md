# NostraCUENTA — identidad institucional única
- Registro desde servidor HTTPS, con token Firebase de inicio de sesión Microsoft reciente, comprobación de identidad del proveedor y del correo institucional. No se acepta el correo ni estado aportados por el cliente.
- Una reserva transaccional por correo normalizado, ID del proveedor Microsoft y usuario corto. La búsqueda de perfiles históricos incluye todos los estados y compara sin mayúsculas/minúsculas. No requiere migrar ni cambiar las cuentas existentes.
- Se crea una credencial interna deshabilitada, se guarda el perfil pendiente y se habilita la credencial. Si una operación falla de forma ambigua, se conserva la reserva para evitar duplicación: Coordinación debe revisar la incidencia. Los choques definitivos de Authentication liberan solo la reserva propia, nunca borran otras credenciales.
- El endpoint administrativo exige el administrador de Google verificado y comprueba todas las cuentas antes de aprobar; dos cuentas sin bloquear para un mismo correo/identidad impiden aprobar cualquiera. Bloquear explícitamente las alternativas y luego aprobar la elegida. Nunca se bloquean, aprueban ni eliminan registros antiguos de forma automática. La vista de duplicados incluye históricos bloqueados.
- Las reglas impiden crear perfiles desde el cliente, reservar directamente usuarios y cambiar identidad/estado desde el cliente. La creación de credenciales de Firebase Auth sin perfil sigue técnicamente posible por el SDK; no concede acceso a NostraCUENTA ni permite sobreescribir la base. Si se requiere impedir también cuentas Auth huérfanas, evaluar Identity Platform y funciones de bloqueo, con sus costes.
- La recuperación por Microsoft muestra el usuario corto solo si existe una cuenta inequívoca. Si hay duplicados, Coordinación decide.
- La validación de Microsoft usa el proveedor y los datos autenticados de Firebase; no se valida por separado el token de Azure ni se cambia la configuración del tenant. La verificación de usuario institucional real debe hacerse de manera dirigida.
- Lectura de campos limitados de todos los perfiles en registro/consulta y revisión administrativa para detectar variantes históricas no indexadas. Adecuado para una institución pequeña; con crecimiento conviene una migración de índice normalizado.
## Despliegue coordinado
1. Desplegar solo `functions:nostraCuentaApi`, realizar prueba de rechazo sin sesión. Confirmar que Firebase Rules compiló.
2. Publicar web (cuenta, chat y admin); comprobar que los scripts nuevos llegan a producción.
3. Desplegar solo `firestore:rules` para cerrar acceso directo de clientes antiguos. Durante la transición, no aprobar cuentas duplicadas. Si los usuarios tienen web en caché, actualizar página.
4. Prueba piloto Microsoft con cuenta institucional de prueba y duplicados ficticios, no crear ni alterar cuentas reales durante el smoke test.
## Pruebas locales
`node --test functions/test/nostracuenta.test.js`: simulación de servidor y transacciones. No depende de una cuenta real. No reemplaza prueba de Firestore/Auth real.

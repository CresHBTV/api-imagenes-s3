const express = require("express");
const multer = require("multer");
const dotenv = require("dotenv");
const crypto = require("node:crypto");
const path = require("node:path");

const {
    S3Client,
    PutObjectCommand,
    ListObjectsV2Command,
    GetObjectCommand
} = require("@aws-sdk/client-s3");

const {
    getSignedUrl
} = require("@aws-sdk/s3-request-presigner");

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3001;

// Conexión con Amazon S3.
// Las credenciales se leen automáticamente desde el archivo .env.
const s3Client = new S3Client({
    region: process.env.AWS_REGION
});

// Multer guarda temporalmente la imagen en la memoria.
const upload = multer({
    storage: multer.memoryStorage(),

    // Tamaño máximo permitido: 5 MB.
    limits: {
        fileSize: 5 * 1024 * 1024
    },

    // Solamente se permiten archivos de imagen.
    fileFilter: (req, file, callback) => {
        if (!file.mimetype.startsWith("image/")) {
            return callback(
                new Error("Solo se permiten archivos de imagen")
            );
        }

        callback(null, true);
    }
});

app.use(express.json());

// Ruta principal para comprobar que la API funciona.
app.get("/", (req, res) => {
    res.status(200).json({
        message: "API de imágenes funcionando"
    });
});

// Subir una imagen a Amazon S3.
app.post(
    "/imagenes",
    upload.single("imagen"),
    async (req, res) => {
        try {
            if (!req.file) {
                return res.status(400).json({
                    error: "Debes enviar una imagen"
                });
            }

            // Obtiene la extensión original del archivo.
            const extension = path
                .extname(req.file.originalname)
                .toLowerCase();

            // Crea un nombre único para evitar archivos repetidos.
            const nombreArchivo =
                `imagenes/${Date.now()}-${crypto.randomUUID()}${extension}`;

            const command = new PutObjectCommand({
                Bucket: process.env.S3_BUCKET_NAME,
                Key: nombreArchivo,
                Body: req.file.buffer,
                ContentType: req.file.mimetype
            });

            await s3Client.send(command);

            res.status(201).json({
                message: "Imagen subida correctamente",
                archivo: nombreArchivo,
                tipo: req.file.mimetype,
                tamaño: req.file.size
            });
        } catch (error) {
            console.error("Error al subir la imagen:", error);

            res.status(500).json({
                error: "No se pudo subir la imagen",
                detalle: error.message
            });
        }
    }
);

// Consultar todas las imágenes almacenadas en Amazon S3.
app.get("/imagenes", async (req, res) => {
    try {
        const command = new ListObjectsV2Command({
            Bucket: process.env.S3_BUCKET_NAME,
            Prefix: "imagenes/"
        });

        const respuesta = await s3Client.send(command);

        const objetos = respuesta.Contents || [];

        // Genera una URL temporal para cada imagen.
        const imagenes = await Promise.all(
            objetos
                .filter((objeto) => !objeto.Key.endsWith("/"))
                .map(async (objeto) => {
                    const url = await getSignedUrl(
                        s3Client,
                        new GetObjectCommand({
                            Bucket: process.env.S3_BUCKET_NAME,
                            Key: objeto.Key
                        }),
                        {
                            // La URL será válida durante una hora.
                            expiresIn: 3600
                        }
                    );

                    return {
                        nombre: objeto.Key,
                        tamaño: objeto.Size,
                        ultimaModificacion: objeto.LastModified,
                        url: url
                    };
                })
        );

        res.status(200).json({
            cantidad: imagenes.length,
            imagenes: imagenes
        });
    } catch (error) {
        console.error("Error al consultar imágenes:", error);

        res.status(500).json({
            error: "No se pudieron consultar las imágenes",
            detalle: error.message
        });
    }
});

// Manejo de errores producidos por Multer.
app.use((error, req, res, next) => {
    if (error instanceof multer.MulterError) {
        return res.status(400).json({
            error: "Error al recibir el archivo",
            detalle: error.message
        });
    }

    if (error) {
        return res.status(400).json({
            error: error.message
        });
    }

    next();
});

// Iniciar el servidor.
app.listen(PORT, () => {
    console.log(
        `Servidor levantado en http://localhost:${PORT}`
    );
});
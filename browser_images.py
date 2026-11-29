"""Import a user-dropped web image without sending browser cookies to its host."""
import asyncio
import ipaddress
from io import BytesIO
from urllib.parse import urljoin, urlsplit

import aiohttp
from aiohttp import web
from PIL import Image

MAX_IMAGE_BYTES = 32 * 1024 * 1024
MAX_IMAGE_PIXELS = 40_000_000


def validate_image_url(value):
    if not isinstance(value, str) or len(value) > 8192:
        raise ValueError("Invalid image URL")
    url = urlsplit(value)
    if url.scheme not in {"http", "https"} or not url.hostname or url.username or url.password:
        raise ValueError("Use a public HTTP or HTTPS image URL")
    if url.port not in {None, 80, 443}:
        raise ValueError("Unsupported image URL port")
    try:
        address = ipaddress.ip_address(url.hostname)
    except ValueError:
        if url.hostname.lower() == "localhost" or url.hostname.lower().endswith((".localhost", ".local")):
            raise ValueError("Local network images are not supported")
    else:
        if not address.is_global:
            raise ValueError("Local network images are not supported")
    return value


class PublicImageResolver(aiohttp.abc.AbstractResolver):
    def __init__(self):
        self.resolver = aiohttp.resolver.DefaultResolver()

    async def resolve(self, host, port=0, family=0):
        addresses = await self.resolver.resolve(host, port, family)
        if not addresses or any(not ipaddress.ip_address(item["host"]).is_global for item in addresses):
            raise ValueError("Local network images are not supported")
        # These checked addresses are used directly by the connector.
        return addresses

    async def close(self):
        await self.resolver.close()


def image_content_type(data):
    try:
        with Image.open(BytesIO(data)) as image:
            if image.width * image.height > MAX_IMAGE_PIXELS:
                raise ValueError("Image is too large")
            content_type = Image.MIME.get(image.format)
            if content_type not in {"image/png", "image/jpeg", "image/webp", "image/gif", "image/avif", "image/bmp", "image/tiff"}:
                raise ValueError("Unsupported image format")
            image.verify()
        return content_type
    except (OSError, Image.DecompressionBombError) as error:
        raise ValueError("The URL did not return a readable image") from error


async def download_image(url):
    url = validate_image_url(url)
    resolver = PublicImageResolver()
    try:
        connector = aiohttp.TCPConnector(resolver=resolver, use_dns_cache=False)
        async with aiohttp.ClientSession(connector=connector, cookie_jar=aiohttp.DummyCookieJar(),
                                         timeout=aiohttp.ClientTimeout(total=25), trust_env=False) as session:
            for _ in range(4):
                async with session.get(url, allow_redirects=False) as response:
                    if response.status in {301, 302, 303, 307, 308}:
                        location = response.headers.get("Location")
                        if not location:
                            raise ValueError("Image redirect has no destination")
                        url = validate_image_url(urljoin(url, location))
                        continue
                    if response.status != 200:
                        raise ValueError(f"Image website returned HTTP {response.status}")
                    if response.content_length and response.content_length > MAX_IMAGE_BYTES:
                        raise ValueError("Image exceeds 32 MB")
                    data = bytearray()
                    async for chunk in response.content.iter_chunked(64 * 1024):
                        data.extend(chunk)
                        if len(data) > MAX_IMAGE_BYTES:
                            raise ValueError("Image exceeds 32 MB")
                    data = bytes(data)
                    content_type = await asyncio.to_thread(image_content_type, data)
                    return data, content_type
            raise ValueError("Too many image redirects")
    finally:
        await resolver.close()


def register_browser_images(server):
    pending = asyncio.Semaphore(3)

    @server.routes.post("/multinode/image/import")
    async def import_image(request):
        try:
            payload = await request.json()
            url = validate_image_url(payload.get("url") if isinstance(payload, dict) else None)
            async with pending:
                data, content_type = await download_image(url)
            return web.Response(body=data, content_type=content_type,
                                headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"})
        except ValueError as error:
            return web.json_response({"error": str(error)}, status=400)
        except (aiohttp.ClientError, asyncio.TimeoutError):
            return web.json_response({"error": "Could not download the image from this website"}, status=502)

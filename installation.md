# Installation instructions on Debian

## Prerequisistes:

### Install java:

```
sudo apt update
sudo apt upgrade -y
sudo apt-get install default-jre
```

### Install verapdf

```
wget http://downloads.verapdf.org/rel/verapdf-installer.zip
unzip verapdf-installer.zip
cd verapdf-<version>
sudo ./verapdf-install
```

#### Move the installed verapdf application somewhere it can be accessed without sudo

```
sudo cp /root/verapdf/verapdf /usr/local/bin/
sudo chmod 755 /usr/local/bin/verapdf
```

## Testing:

start local server:

```
npm run start
```

```
curl -X POST http://localhost:3000/audit \
  -H "Content-Type: application/json" \
  -d '{"url": "https://s3.us-east-1.amazonaws.com/[testbucker]/[testfile].pdf"}'
```

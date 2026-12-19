//! A small receive-only MQTT broker for the shop's sensors.
//!
//! Two kinds of client publish here. The network server of the shop's LoRaWAN
//! gateway (ChirpStack on a SenseCAP M2, for example) publishes one event for
//! each uplink, and each Wi-Fi sensor with ESPHome firmware publishes its own
//! readings. This broker listens on the shop LAN, accepts MQTT 3.1.1 and 5
//! clients with the user name and password of `sensors.json`, and hands each
//! published message whose topic matches one of its filters to its receiver.
//! A client that goes away without DISCONNECT leaves its will message, as
//! MQTT says: an ESPHome node's will tells that it is offline. The broker
//! answers a subscription with a refusal and forwards nothing: no other
//! program reads here. It needs only the standard library and no async
//! runtime.

use std::io::{ErrorKind, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::mpsc::Sender;
use std::thread;
use std::time::{Duration, Instant};

const BIND_RETRY: Duration = Duration::from_secs(30);
const READ_TICK: Duration = Duration::from_millis(500);
/// A client must send CONNECT this soon after it connects.
const CONNECT_WAIT: Duration = Duration::from_secs(10);
/// The wait for a client that asked for no keep-alive.
const LONGEST_SILENCE: Duration = Duration::from_secs(300);
/// The network server and each Wi-Fi sensor hold one connection.
const MOST_CLIENTS: usize = 48;
/// A message larger than this closes the connection.
const LARGEST_PACKET: usize = 256 * 1024;

const CONNECT: u8 = 1;
const PUBLISH: u8 = 3;
const PUBACK: u8 = 4;
const SUBSCRIBE: u8 = 8;
const PINGREQ: u8 = 12;
const DISCONNECT: u8 = 14;

/// Where the broker listens, whom it accepts and what it keeps.
#[derive(Clone, Debug)]
pub struct Listen {
    pub host: String,
    pub port: u16,
    pub username: Option<String>,
    pub password: Option<String>,
    /// MQTT topic filters, with `+` and `#`.
    pub topics: Vec<String>,
}

/// One message that a client published.
#[derive(Debug)]
pub struct Delivery {
    pub topic: String,
    pub payload: Vec<u8>,
}

/// Listens on its own thread until the receiver goes away. A port that is
/// taken is tried again, so the other adapters keep running.
pub fn spawn(listen: Listen, deliveries: Sender<Delivery>) {
    thread::spawn(move || {
        let listener = loop {
            match TcpListener::bind((listen.host.as_str(), listen.port)) {
                Ok(listener) => break listener,
                Err(error) => {
                    eprintln!(
                        "The sensor broker cannot listen on {}:{}: {error}",
                        listen.host, listen.port
                    );
                    thread::sleep(BIND_RETRY);
                }
            }
        };
        eprintln!(
            "The sensor broker listens on {}:{} for {}.",
            listen.host,
            listen.port,
            listen.topics.join(", ")
        );
        let clients = Arc::new(AtomicUsize::new(0));
        for stream in listener.incoming() {
            let Ok(stream) = stream else { continue };
            if clients.load(Ordering::SeqCst) >= MOST_CLIENTS {
                eprintln!("The sensor broker has {MOST_CLIENTS} clients and takes no more.");
                continue;
            }
            clients.fetch_add(1, Ordering::SeqCst);
            let (listen, deliveries, clients) =
                (listen.clone(), deliveries.clone(), Arc::clone(&clients));
            thread::spawn(move || {
                let peer = stream
                    .peer_addr()
                    .map_or_else(|_| "a client".to_string(), |peer| peer.to_string());
                if let Err(error) = serve(stream, &listen, &deliveries) {
                    eprintln!("The sensor broker closed {peer}: {error}");
                }
                clients.fetch_sub(1, Ordering::SeqCst);
            });
        }
    });
}

fn serve(
    mut stream: TcpStream,
    listen: &Listen,
    deliveries: &Sender<Delivery>,
) -> Result<(), String> {
    stream
        .set_read_timeout(Some(READ_TICK))
        .map_err(|error| error.to_string())?;
    let mut reader = PacketReader::default();
    let connect = reader.next_within(&mut stream, CONNECT_WAIT)?;
    if connect.kind != CONNECT {
        return Err("it did not start with CONNECT".to_string());
    }
    let mut session = Session::of(&connect.body)?;
    let accepted = match &listen.username {
        None => true,
        Some(username) => {
            session.username.as_deref() == Some(username.as_str())
                && session.password.as_deref() == listen.password.as_deref()
        }
    };
    // MQTT 5 adds an empty property list to CONNACK.
    let refusal = match (accepted, session.level) {
        (true, _) => 0,
        (false, 5) => 0x86,
        (false, _) => 4,
    };
    if session.level == 5 {
        write(&mut stream, &[0x20, 3, 0, refusal, 0])?;
    } else {
        write(&mut stream, &[0x20, 2, 0, refusal])?;
    }
    if !accepted {
        return Err("its user name or password does not match sensors.json".to_string());
    }
    let will = session.will.take();
    let ended = receive(&mut stream, &mut reader, &session, listen, deliveries);
    // MQTT 3.1.2.5: a client that leaves without DISCONNECT leaves its will.
    if ended.is_err()
        && let Some(will) = will
        && covers_any(&listen.topics, &will.topic)
    {
        let _ = deliveries.send(will);
    }
    ended
}

/// The packets of one accepted client, until it sends DISCONNECT (Ok) or
/// goes away (Err).
fn receive(
    stream: &mut TcpStream,
    reader: &mut PacketReader,
    session: &Session,
    listen: &Listen,
    deliveries: &Sender<Delivery>,
) -> Result<(), String> {
    let silence = match session.keep_alive {
        0 => LONGEST_SILENCE,
        seconds => Duration::from_secs(u64::from(seconds)) * 3 / 2,
    };
    let mut last_heard = Instant::now();
    loop {
        if last_heard.elapsed() > silence {
            return Err("it stopped sending".to_string());
        }
        let Some(packet) = reader.poll(stream)? else {
            continue;
        };
        last_heard = Instant::now();
        match packet.kind {
            PUBLISH => {
                let (delivery, packet_id) = publish_of(&packet, session.level)?;
                if let Some(id) = packet_id {
                    write(stream, &[PUBACK << 4, 2, (id >> 8) as u8, id as u8])?;
                }
                if covers_any(&listen.topics, &delivery.topic) && deliveries.send(delivery).is_err()
                {
                    return Ok(());
                }
            }
            SUBSCRIBE => {
                let id = packet.body.get(..2).ok_or("a SUBSCRIBE has no id")?;
                // 0x80 refuses each filter: this broker forwards nothing.
                if session.level == 5 {
                    write(stream, &[0x90, 4, id[0], id[1], 0, 0x80])?;
                } else {
                    write(stream, &[0x90, 3, id[0], id[1], 0x80])?;
                }
            }
            PINGREQ => write(stream, &[0xd0, 0])?,
            DISCONNECT => return Ok(()),
            _ => {}
        }
    }
}

fn write(stream: &mut TcpStream, bytes: &[u8]) -> Result<(), String> {
    stream.write_all(bytes).map_err(|error| error.to_string())
}

fn covers_any(filters: &[String], topic: &str) -> bool {
    filters.iter().any(|filter| covers(filter, topic))
}

/// True when an MQTT topic filter with `+` and `#` covers a topic.
fn covers(filter: &str, topic: &str) -> bool {
    let mut levels = topic.split('/');
    for wanted in filter.split('/') {
        if wanted == "#" {
            return true;
        }
        match levels.next() {
            Some(level) if wanted == "+" || wanted == level => {}
            _ => return false,
        }
    }
    levels.next().is_none()
}

/// What a client's CONNECT says.
struct Session {
    level: u8,
    keep_alive: u16,
    username: Option<String>,
    password: Option<String>,
    /// The message to deliver when the client goes away without DISCONNECT.
    will: Option<Delivery>,
}

impl Session {
    fn of(body: &[u8]) -> Result<Self, String> {
        let mut cursor = Cursor { bytes: body, at: 0 };
        if cursor.text()? != "MQTT" {
            return Err("it does not speak MQTT 3.1.1 or 5".to_string());
        }
        let level = cursor.byte()?;
        if level != 4 && level != 5 {
            return Err(format!("it speaks MQTT protocol level {level}"));
        }
        let flags = cursor.byte()?;
        let keep_alive = u16::from_be_bytes([cursor.byte()?, cursor.byte()?]);
        if level == 5 {
            cursor.skip_properties()?;
        }
        cursor.text()?;
        let will = if flags & 0b0000_0100 != 0 {
            if level == 5 {
                cursor.skip_properties()?;
            }
            let topic = cursor.text()?;
            let payload = cursor.binary()?.to_vec();
            Some(Delivery { topic, payload })
        } else {
            None
        };
        let username = if flags & 0b1000_0000 != 0 {
            Some(cursor.text()?)
        } else {
            None
        };
        let password = if flags & 0b0100_0000 != 0 {
            Some(String::from_utf8_lossy(cursor.binary()?).into_owned())
        } else {
            None
        };
        Ok(Self {
            level,
            keep_alive,
            username,
            password,
            will,
        })
    }
}

struct Cursor<'a> {
    bytes: &'a [u8],
    at: usize,
}

impl<'a> Cursor<'a> {
    fn byte(&mut self) -> Result<u8, String> {
        let byte = *self.bytes.get(self.at).ok_or("a packet is cut short")?;
        self.at += 1;
        Ok(byte)
    }

    fn binary(&mut self) -> Result<&'a [u8], String> {
        let length = usize::from(u16::from_be_bytes([self.byte()?, self.byte()?]));
        let value = self
            .bytes
            .get(self.at..self.at + length)
            .ok_or("a packet is cut short")?;
        self.at += length;
        Ok(value)
    }

    fn text(&mut self) -> Result<String, String> {
        Ok(String::from_utf8_lossy(self.binary()?).into_owned())
    }

    fn varint(&mut self) -> Result<usize, String> {
        let mut value = 0usize;
        for shift in [0, 7, 14, 21] {
            let byte = self.byte()?;
            value |= usize::from(byte & 0x7f) << shift;
            if byte & 0x80 == 0 {
                return Ok(value);
            }
        }
        Err("a length is malformed".to_string())
    }

    /// MQTT 5 properties: a length, then bytes this broker does not read.
    fn skip_properties(&mut self) -> Result<(), String> {
        let length = self.varint()?;
        if self.at + length > self.bytes.len() {
            return Err("a packet is cut short".to_string());
        }
        self.at += length;
        Ok(())
    }
}

/// The topic and payload of a PUBLISH, and its packet id at QoS 1.
fn publish_of(packet: &Packet, level: u8) -> Result<(Delivery, Option<u16>), String> {
    let qos = (packet.flags >> 1) & 0b11;
    if qos == 2 {
        return Err("it publishes at QoS 2; set QoS 0 or 1".to_string());
    }
    let mut cursor = Cursor {
        bytes: &packet.body,
        at: 0,
    };
    let topic = cursor.text()?;
    let packet_id = if qos == 1 {
        Some(u16::from_be_bytes([cursor.byte()?, cursor.byte()?]))
    } else {
        None
    };
    if level == 5 {
        cursor.skip_properties()?;
    }
    let payload = packet.body[cursor.at..].to_vec();
    Ok((Delivery { topic, payload }, packet_id))
}

/// A packet's type and flags, and its bytes after the fixed header.
struct Packet {
    kind: u8,
    flags: u8,
    body: Vec<u8>,
}

#[derive(Default)]
struct PacketReader {
    buffer: Vec<u8>,
}

impl PacketReader {
    /// One whole packet, or None after a quiet tick.
    fn poll(&mut self, stream: &mut TcpStream) -> Result<Option<Packet>, String> {
        if let Some(packet) = self.take()? {
            return Ok(Some(packet));
        }
        let mut chunk = [0u8; 4096];
        match stream.read(&mut chunk) {
            Ok(0) => Err("it closed the connection".to_string()),
            Ok(count) => {
                self.buffer.extend_from_slice(&chunk[..count]);
                self.take()
            }
            Err(error) if matches!(error.kind(), ErrorKind::WouldBlock | ErrorKind::TimedOut) => {
                Ok(None)
            }
            Err(error) => Err(error.to_string()),
        }
    }

    fn next_within(&mut self, stream: &mut TcpStream, limit: Duration) -> Result<Packet, String> {
        let started = Instant::now();
        while started.elapsed() < limit {
            if let Some(packet) = self.poll(stream)? {
                return Ok(packet);
            }
        }
        Err("it sent nothing in time".to_string())
    }

    /// The first whole packet in the buffer, if one is there.
    fn take(&mut self) -> Result<Option<Packet>, String> {
        let Some(first) = self.buffer.first().copied() else {
            return Ok(None);
        };
        let mut length = 0usize;
        let mut index = 1;
        for shift in [0, 7, 14, 21, 28] {
            if shift == 28 {
                return Err("it sent a malformed length".to_string());
            }
            let Some(byte) = self.buffer.get(index).copied() else {
                return Ok(None);
            };
            length |= usize::from(byte & 0x7f) << shift;
            index += 1;
            if byte & 0x80 == 0 {
                break;
            }
        }
        if length > LARGEST_PACKET {
            return Err(format!("it sent a packet of {length} bytes"));
        }
        if self.buffer.len() < index + length {
            return Ok(None);
        }
        let body = self.buffer[index..index + length].to_vec();
        self.buffer.drain(..index + length);
        Ok(Some(Packet {
            kind: first >> 4,
            flags: first & 0x0f,
            body,
        }))
    }
}

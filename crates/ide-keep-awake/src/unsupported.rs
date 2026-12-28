use crate::System;
use std::convert::Infallible;
use std::io;

pub struct Power;

impl System for Power {
    type Hold = Infallible;

    fn hold(&self, _reason: &str) -> io::Result<Infallible> {
        Err(io::ErrorKind::Unsupported.into())
    }

    fn run(&self, _program: &str, _args: &[&str]) -> io::Result<String> {
        Err(io::ErrorKind::Unsupported.into())
    }

    fn detach(&self, _script: &str, _args: &[&str]) -> io::Result<()> {
        Err(io::ErrorKind::Unsupported.into())
    }

    fn exists(&self, _path: &str) -> bool {
        false
    }
}
